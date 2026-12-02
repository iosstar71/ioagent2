// =============================================================================
// IOSTAR-Lens — 메타정보 규칙으로 행을 읽어 열 단위(코드화) 자료로 만듦
//  - 문자(차원 · 키 · 이벤트): 사전(dict) + 코드(Int32Array, 빈 값 = -1)
//  - 숫자 · 날짜: Float64Array (빈 값 = NaN, 날짜는 "시간대 없는" 밀리초 = Date.UTC 기준)
//  - 내용 오류는 열 · 행 단위로 모음 (원본 파일의 행 번호 · 열 이름 · 값 · 이유)
// =============================================================================
function LensColumnsModule() {
  "use strict";

  const ROLES = ["dim", "measure", "date", "key", "event", "skip"];
  const TYPES = ["text", "int", "number", "date", "datetime"];
  const ROLE_LABEL = { dim: "차원", measure: "측정값", date: "날짜", key: "키", event: "이벤트", skip: "제외" };
  const TYPE_LABEL = { text: "문자", int: "정수", number: "실수", date: "날짜", datetime: "날짜시각" };
  const DAY = 86400000;
  const MAX_ERROR_DETAIL = 5000;

  // ---------------------------------------------------------------------------
  // 값 해석
  // ---------------------------------------------------------------------------
  function cellText(v) {
    if (v === undefined || v === null) return "";
    if (typeof v === "string") return v.trim();
    if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
    return String(v);
  }

  function parseNumber(v) {
    if (typeof v === "number") return v;
    if (typeof v === "boolean") return v ? 1 : 0;
    let s = cellText(v);
    if (!s) return NaN;
    if (s.indexOf(",") >= 0) s = s.replace(/,(?=\d{3}(\D|$))/g, "");
    if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)) return NaN;
    return +s;
  }

  function serialToMs(serial, date1904) {
    return Math.round(((date1904 ? serial + 1462 : serial) - 25569) * DAY);
  }

  const DATE_RE = /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})\.?(?:[ T]+(?:(오전|오후|AM|PM|am|pm)\s*)?(\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?\s*(오전|오후|AM|PM|am|pm)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;
  // 숫자만 붙여 쓴 날짜 · 타임키: YYYYMMDD · YYYYMMDDHHMM · YYYYMMDDHHMMSS · 그 뒤 초 아래 자리(1~6자리, 예 17자리 = 밀리초)
  const COMPACT_RE = /^(\d{4})(\d{2})(\d{2})(?:[ T]?(\d{2})(\d{2})(?:(\d{2})(\d{1,6})?)?)?$/;

  // 반환: 밀리초(시간대 없는 값) 또는 NaN
  function parseDate(v, date1904) {
    if (typeof v === "number") {
      if (v > 0 && v < 2958466) return serialToMs(v, date1904);
      // 엑셀에 숫자로 저장된 타임키 (예: 20261201112023) — 자리 글자로 바꿔 해석
      if (v >= 1e7 && v < 1e21 && Math.floor(v) === v) return parseDate(v.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 0 }), date1904);
      return NaN;
    }
    const s = cellText(v);
    if (!s) return NaN;
    let m = DATE_RE.exec(s);
    let y, mo, d, h = 0, mi = 0, se = 0, ms = 0;
    if (m) {
      y = +m[1]; mo = +m[2]; d = +m[3];
      if (m[5] != null) {
        h = +m[5]; mi = +m[6]; se = m[7] ? +m[7] : 0; ms = m[8] ? +(m[8] + "00").slice(0, 3) : 0;
        const ap = m[4] || m[9];
        if (ap) {
          const pm = ap === "오후" || ap === "PM" || ap === "pm";
          if (h > 12) return NaN;
          if (pm && h < 12) h += 12;
          if (!pm && h === 12) h = 0;
        }
      }
    } else if ((m = COMPACT_RE.exec(s))) {
      y = +m[1]; mo = +m[2]; d = +m[3];
      if (m[4]) { h = +m[4]; mi = +m[5]; se = m[6] ? +m[6] : 0; ms = m[7] ? +(m[7] + "00").slice(0, 3) : 0; }
    } else return NaN;
    if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 24 || mi > 59 || se > 59) return NaN;
    const t = Date.UTC(y, mo - 1, d, h, mi, se, ms);
    const chk = new Date(t);
    if (h < 24 && chk.getUTCDate() !== d) return NaN; // 2월 30일 같은 날
    return t;
  }

  function fmtDate(ms, withTime) {
    if (!isFinite(ms)) return "";
    const d = new Date(ms);
    const p = n => (n < 10 ? "0" : "") + n;
    const s = d.getUTCFullYear() + "-" + p(d.getUTCMonth() + 1) + "-" + p(d.getUTCDate());
    if (!withTime) return s;
    const msPart = d.getUTCMilliseconds() ? "." + String(d.getUTCMilliseconds()).padStart(3, "0") : "";
    return s + " " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes()) + ":" + p(d.getUTCSeconds()) + msPart;
  }

  function colLetter(i) {
    let s = "";
    i++;
    while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }

  function isTextType(t) { return t === "text"; }

  // ---------------------------------------------------------------------------
  // 늘어나는 배열 (행 수를 미리 모름)
  // ---------------------------------------------------------------------------
  const CHUNK = 65536;
  function Grow(Type) {
    this.Type = Type; this.chunks = []; this.cur = new Type(CHUNK); this.pos = 0; this.length = 0;
  }
  Grow.prototype.push = function (v) {
    if (this.pos === CHUNK) { this.chunks.push(this.cur); this.cur = new this.Type(CHUNK); this.pos = 0; }
    this.cur[this.pos++] = v; this.length++;
  };
  Grow.prototype.done = function () {
    const out = new this.Type(this.length);
    let o = 0;
    for (const c of this.chunks) { out.set(c, o); o += c.length; }
    out.set(this.cur.subarray(0, this.pos), o);
    this.chunks = []; this.cur = null;
    return out;
  };

  // ---------------------------------------------------------------------------
  // 머리줄 → 메타정보 열 위치 연결
  // ---------------------------------------------------------------------------
  function normName(s) { return cellText(s).replace(/\s+/g, " "); }

  function headerNames(cells) {
    const seen = {};
    const out = [];
    const n = cells.length;
    for (let i = 0; i < n; i++) {
      let name = normName(cells[i]);
      if (!name) name = colLetter(i) + "열";
      if (seen[name]) { seen[name]++; name = name + " (" + seen[name] + ")"; } else seen[name] = 1;
      out.push(name);
    }
    while (out.length && /^[A-Z]+열$/.test(out[out.length - 1]) && !normName(cells[out.length - 1])) out.pop();
    return out;
  }

  // 반환: { map: [meta 열 → 파일 열 위치], missing: [이름], extra: [이름] }
  function mapHeader(meta, header) {
    const pos = {};
    header.forEach((h, i) => { pos[h] = i; });
    const map = [], missing = [];
    meta.columns.forEach(c => {
      const i = pos[c.name];
      if (i === undefined) { missing.push(c.name); map.push(-1); } else map.push(i);
    });
    const used = new Set(meta.columns.map(c => c.name));
    const extra = header.filter(h => !used.has(h));
    return { map, missing, extra };
  }

  // ---------------------------------------------------------------------------
  // 열 만들기
  // ---------------------------------------------------------------------------
  function createBuilder(meta, map, opts) {
    opts = opts || {};
    const date1904 = !!opts.date1904;
    const cols = meta.columns.map((c, i) => ({ def: c, src: map[i] })).filter(x => x.def.role !== "skip" && x.src >= 0);
    const state = cols.map(({ def }) => {
      const text = isTextType(def.type);
      const st = {
        def, text,
        data: new Grow(text ? Int32Array : Float64Array),
        dict: text ? [] : null, lookup: text ? new Map() : null,
        allowed: def.rules && def.rules.allowed && def.rules.allowed.length ? new Set(def.rules.allowed.map(cellText)) : null,
        seen: def.rules && def.rules.unique ? new Map() : null,
        min: def.rules && def.rules.min !== "" && def.rules.min != null ? (def.type === "date" || def.type === "datetime" ? parseDate(def.rules.min) : +def.rules.min) : NaN,
        max: def.rules && def.rules.max !== "" && def.rules.max != null ? (def.type === "date" || def.type === "datetime" ? parseDate(def.rules.max) : +def.rules.max) : NaN,
        errors: 0, lossy: 0
      };
      return st;
    });
    const rowNos = new Grow(Int32Array);
    const errorList = [];
    const errorCount = {};
    let rows = 0, dropped = 0, empty = 0;
    const dropOnError = meta.onError === "drop";
    const maxErrors = opts.maxErrors || MAX_ERROR_DETAIL;
    const pending = new Array(state.length);

    function err(st, rowNo, srcIdx, value, kind, msg) {
      st.errors++;
      const key = st.def.name + "\u0001" + kind;
      errorCount[key] = (errorCount[key] || 0) + 1;
      if (errorList.length < maxErrors) {
        errorList.push({ row: rowNo, col: colLetter(srcIdx), name: st.def.name, value: cellText(value).slice(0, 80), kind, msg });
      }
    }

    function addRow(cells, rowNo) {
      let any = false;
      for (let k = 0; k < cells.length; k++) { const v = cells[k]; if (v !== undefined && v !== null && v !== "") { any = true; break; } }
      if (!any) { empty++; return; }
      let bad = false;
      for (let j = 0; j < state.length; j++) {
        const st = state[j], src = cols[j].src, def = st.def;
        const raw = cells[src];
        const txt = typeof raw === "string" ? raw.trim() : raw;
        const blank = txt === undefined || txt === null || txt === "";
        let val;
        if (blank) {
          if (def.rules && def.rules.required) { err(st, rowNo, src, "", "required", "빈 값입니다 (필수 열)"); bad = true; }
          val = st.text ? -1 : NaN;
        } else if (st.text) {
          const s = cellText(txt);
          if (st.allowed && !st.allowed.has(s)) { err(st, rowNo, src, s, "allowed", "허용 값 목록에 없습니다"); bad = true; }
          let code = st.lookup.get(s);
          if (code === undefined) { code = st.dict.length; st.dict.push(s); st.lookup.set(s, code); }
          val = code;
        } else if (def.type === "date" || def.type === "datetime") {
          // 엑셀은 숫자를 15자리까지만 보관 → 16자리 이상 숫자 타임키는 끝자리가 이미 0 으로 잘려 있음
          if (typeof txt === "number" && txt >= 1e15) st.lossy++;
          val = parseDate(txt, date1904);
          if (!isFinite(val)) { err(st, rowNo, src, txt, "type", def.type === "date" ? "날짜로 읽을 수 없습니다" : "날짜시각으로 읽을 수 없습니다"); bad = true; val = NaN; }
          else if (def.type === "date") val = Math.floor(val / DAY) * DAY;
        } else {
          val = parseNumber(txt);
          if (!isFinite(val)) { err(st, rowNo, src, txt, "type", "숫자가 아닙니다"); bad = true; val = NaN; }
          else if (def.type === "int" && Math.floor(val) !== val) { err(st, rowNo, src, txt, "type", "정수가 아닙니다"); bad = true; }
        }
        if (!st.text && isFinite(val)) {
          if (isFinite(st.min) && val < st.min) { err(st, rowNo, src, txt, "min", "최소값보다 작습니다"); bad = true; }
          if (isFinite(st.max) && val > st.max) { err(st, rowNo, src, txt, "max", "최대값보다 큽니다"); bad = true; }
        }
        if (st.seen && !blank) {
          const k = st.text ? val : val;
          const first = st.seen.get(k);
          if (first !== undefined) { err(st, rowNo, src, txt, "unique", "중복 값입니다 (처음 나온 행: " + first + ")"); bad = true; }
          else st.seen.set(k, rowNo);
        }
        pending[j] = val;
      }
      if (bad && dropOnError) { dropped++; return; }
      for (let j = 0; j < state.length; j++) state[j].data.push(pending[j]);
      rowNos.push(rowNo);
      rows++;
    }

    function finish() {
      const columns = state.map(st => ({
        name: st.def.name, role: st.def.role, type: st.def.type,
        kind: st.text ? "dict" : "num",
        data: st.data.done(),
        dict: st.dict
      }));
      const summary = [];
      for (const key in errorCount) {
        const [name, kind] = key.split("\u0001");
        summary.push({ name, kind, count: errorCount[key] });
      }
      const warnings = state.filter(st => st.lossy).map(st => ({
        name: st.def.name, count: st.lossy,
        msg: "엑셀에 숫자로 저장된 긴 타임키(16자리 이상)는 엑셀이 15자리까지만 보관해 끝자리(밀리초)가 0 으로 바뀌어 있습니다. 밀리초까지 필요하면 원본 CSV 를 쓰거나, 엑셀에서 이 열을 텍스트 형식으로 저장해 주세요."
      }));
      return {
        table: { rowCount: rows, rowNos: rowNos.done(), columns },
        report: { rows, dropped, empty, errorTotal: summary.reduce((a, b) => a + b.count, 0), errors: errorList, errorSummary: summary, truncated: errorList.length >= maxErrors, warnings }
      };
    }

    return { addRow, finish };
  }

  // ---------------------------------------------------------------------------
  // 새 메타정보 제안 (머리줄 + 앞부분 행으로 역할 · 자료형 추정)
  // ---------------------------------------------------------------------------
  function suggestColumns(header, sampleRows, date1904) {
    return header.map((name, i) => {
      const hintDateName = /일자|날짜|일시|시각|시간|date|time|dt$|_at$|타임/i.test(name);
      let n = 0, nums = 0, ints = 0, dates = 0, dateTimes = 0, serialLike = 0;
      const distinct = new Set();
      for (const r of sampleRows) {
        const v = r[i];
        const t = typeof v === "string" ? v.trim() : v;
        if (t === undefined || t === null || t === "") continue;
        n++;
        if (distinct.size < 5000) distinct.add(cellText(t));
        // 12자리 이상 숫자 = 붙여 쓴 날짜시각(타임키)일 가능성 — 날짜로 해석되면 날짜로 셈 (8자리는 이름이 날짜일 때만)
        const digits = typeof t === "number" ? (Number.isInteger(t) ? String(t) : "") : /^\d+$/.test(t) ? t : "";
        if (digits.length >= 12 || (digits.length === 8 && hintDateName)) {
          const d = parseDate(digits, date1904);
          if (isFinite(d)) { dates++; if (d % DAY !== 0 || digits.length >= 12) dateTimes++; continue; }
        }
        const num = parseNumber(t);
        if (isFinite(num)) {
          nums++;
          if (Math.floor(num) === num) ints++;
          if (typeof t === "number" && t > 20000 && t < 80000) serialLike++;
          continue;
        }
        const d = parseDate(t, date1904);
        if (isFinite(d)) { dates++; if (d % DAY !== 0) dateTimes++; }
      }
      const hintDate = hintDateName;
      const hintKey = /^id$|코드|번호|key|_id$|^no$|^no\./i.test(name);
      const hintEvent = /상태|이벤트|구분|event|status|state|시작.?종료|발생/i.test(name);
      let role = "dim", type = "text";
      if (n === 0) { role = "dim"; type = "text"; }
      else if (dates >= n * 0.95) { role = "date"; type = dateTimes ? "datetime" : "date"; }
      else if (nums >= n * 0.95) {
        if (hintDate && serialLike >= n * 0.9) { role = "date"; type = ints === n ? "date" : "datetime"; }
        else if (hintKey) { role = "key"; type = "text"; }
        else { role = "measure"; type = ints === n ? "int" : "number"; }
      } else if (hintEvent) role = "event";
      else if (distinct.size > Math.max(50, n * 0.9) || hintKey) role = "key";
      return { name, role, type, rules: { required: false, min: "", max: "", allowed: [], unique: false } };
    });
  }

  // 파일에 맞는 메타정보 찾기 (내 자료 화면 [파일 읽기])
  //  headerOf(meta) → 그 메타정보의 머리줄 위치에서 읽은 열 이름 (headerNames 결과)
  //  맞음 = 메타정보의 열이 모두 파일에 있음. 순서: 맞음 → 파일 이름 힌트 → 맞는 열 많음 → 파일에만 있는 열 적음
  //  돌려줌: [{ meta, full, missing:[열], extra:[열], hint }] (열이 하나도 안 맞는 메타정보는 뺌)
  function rankMetas(metas, headerOf, fileName) {
    const out = [];
    metas.forEach(meta => {
      if (!meta.columns || !meta.columns.length) return;
      const header = headerOf(meta);
      if (!header) return;
      const m = mapHeader(meta, header);
      const matched = meta.columns.length - m.missing.length;
      if (!matched) return;
      const hint = !!(meta.source && meta.source.fileHint && fileName && fileName.indexOf(meta.source.fileHint) >= 0);
      out.push({ meta, full: !m.missing.length, missing: m.missing, extra: m.extra, matched, hint });
    });
    return out.sort((a, b) => (b.full - a.full) || (b.hint - a.hint) || (b.matched - a.matched) || (a.extra.length - b.extra.length));
  }

  // 메타정보 기본 모양
  function newMeta(name) {
    return {
      id: "m" + Date.now().toString(36),
      name: name || "새 메타정보",
      source: { kind: "csv", fileHint: "", sheet: "", encoding: "auto", delimiter: "auto" },
      headerRow: 1, dataStartRow: 2,
      kind: "fact",
      reload: "replace",
      onError: "blank",
      columns: [],
      intervals: null,
      updated: new Date().toISOString()
    };
  }

  // 메타정보 자체 점검 — 저장 전에
  function checkMeta(meta) {
    const out = [];
    if (!meta.name || !String(meta.name).trim()) out.push("메타정보 이름이 비어 있습니다.");
    if (!(meta.headerRow >= 1)) out.push("머리줄 위치는 1 이상이어야 합니다.");
    if (!(meta.dataStartRow > meta.headerRow)) out.push("자료 시작 행은 머리줄보다 아래여야 합니다.");
    const names = new Set();
    meta.columns.forEach(c => {
      if (names.has(c.name)) out.push("열 이름이 겹칩니다: " + c.name);
      names.add(c.name);
      if (ROLES.indexOf(c.role) < 0) out.push(c.name + ": 열 의미가 올바르지 않습니다.");
      if (TYPES.indexOf(c.type) < 0) out.push(c.name + ": 자료형이 올바르지 않습니다.");
      if ((c.role === "dim" || c.role === "key" || c.role === "event") && c.type !== "text") out.push(c.name + ": " + ROLE_LABEL[c.role] + " 열은 자료형이 문자여야 합니다.");
      if (c.role === "measure" && c.type !== "int" && c.type !== "number") out.push(c.name + ": 측정값 열은 자료형이 정수 · 실수여야 합니다.");
      if (c.role === "date" && c.type !== "date" && c.type !== "datetime") out.push(c.name + ": 날짜 열은 자료형이 날짜 · 날짜시각이어야 합니다.");
      const r = c.rules || {};
      if (r.min !== "" && r.max !== "" && r.min != null && r.max != null && c.type !== "text") {
        const a = c.type === "date" || c.type === "datetime" ? parseDate(r.min) : +r.min;
        const b = c.type === "date" || c.type === "datetime" ? parseDate(r.max) : +r.max;
        if (isFinite(a) && isFinite(b) && a > b) out.push(c.name + ": 최소값이 최대값보다 큽니다.");
      }
    });
    if (meta.kind === "master" && !meta.columns.some(c => c.role === "key")) out.push("기준 표는 의미가 '키'인 열이 하나 이상 있어야 합니다 (예: 설비코드).");
    const iv = meta.intervals;
    if (iv && iv.enabled) {
      const by = n => meta.columns.find(c => c.name === n && c.role !== "skip");
      if (!by(iv.item)) out.push("구간 변환: 항목 열을 고르세요.");
      if (!by(iv.time) || (by(iv.time).type !== "datetime" && by(iv.time).type !== "date")) out.push("구간 변환: 시각 열은 날짜시각 자료형이어야 합니다.");
      if (!by(iv.state)) out.push("구간 변환: 상태 열을 고르세요.");
      if (iv.kind && !by(iv.kind)) out.push("구간 변환: 시작/종료 구분 열을 찾을 수 없습니다.");
    }
    return out;
  }

  return {
    ROLES, TYPES, ROLE_LABEL, TYPE_LABEL, DAY,
    cellText, parseNumber, parseDate, serialToMs, fmtDate, colLetter,
    headerNames, mapHeader, rankMetas, createBuilder, suggestColumns, newMeta, checkMeta, Grow
  };
}
if (typeof module !== "undefined") module.exports = LensColumnsModule;

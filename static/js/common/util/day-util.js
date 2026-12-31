// =============================================================================
// 날짜 도움 함수 (기준일 · 남은 날 · 마감 표시) — 여러 화면이 함께 씀
//  - 날짜 글자는 모두 "YYYY-MM-DD". 다른 파일에서 날짜 글자를 직접 만들거나 풀지 않음 (구조 검사)
// =============================================================================

var DayUtil = {
  // 날짜 → "YYYY-MM-DD" (이 PC 의 날짜 그대로 — toISOString 은 세계 표준시라 한국에서는 오전 9시 전에 하루 밀림)
  iso(d) { return this.ymd(d.getFullYear(), d.getMonth() + 1, d.getDate()); },
  // 년 · 월(1 ~ 12) · 일 숫자 → "YYYY-MM-DD" / "YYYY-MM"
  ymd(y, m, d) { return `${this.ym(y, m)}-${String(d).padStart(2, "0")}`; },
  ym(y, m) { return `${y}-${String(m).padStart(2, "0")}`; },
  // 그 달("YYYY-MM" 또는 그 달의 날짜)의 마지막 날
  monthEnd(month) { const [y, m] = String(month).split("-").map(Number); return this.iso(new Date(y, m, 0)); },
  // 그날이 든 주의 첫날 (Date, wsd: 0 일 ~ 6 토) — 주차를 나누는 곳은 모두 이것만
  weekStart(d, wsd) { const x = new Date(d); x.setDate(x.getDate() - (x.getDay() - wsd + 7) % 7); return x; },
  // "YYYY-MM-DD" → 그날 0시 (이 PC 의 날짜) — new Date("YYYY-MM-DD") 는 세계 표준시 0시라 미국 등에서는 전날 · 요일이 달라짐
  day(iso) { return new Date(String(iso || "").slice(0, 10) + "T00:00:00"); },
  // 사람이 쓴 날짜 글자(엑셀 · 붙여넣기) → "YYYY-MM-DD", 빈 값 · "-" → "", 읽을 수 없거나 없는 날짜(2월 31일 · 미정) → null
  //  2026-06-01 · 2026.6.1 · 2026년 6월 1일 · 20260601 · 26-06-01 · 엑셀 날짜 숫자(46174). 뒤에 요일 · 시각이 붙어도 됨
  parse(v) {
    const s = String(v === null || v === undefined ? "" : v).trim();
    if (!s || s === "-") return "";
    if (/^\d{5}(\.\d+)?$/.test(s) && +s > 20000 && +s < 80000) return new Date((Math.floor(+s) - 25569) * 86400000).toISOString().slice(0, 10);
    const m = /^(\d{4})(\d{2})(\d{2})$/.exec(s) || /^(\d{4}|[2-9]\d)\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})(?!\d)/.exec(s);
    if (!m) return null;
    const iso = this.ymd(m[1].length === 2 ? "20" + m[1] : m[1], +m[2], +m[3]), d = this.day(iso);
    return !isNaN(d.getTime()) && this.iso(d) === iso ? iso : null;
  },
  // 프로젝트 시간대 (app.ini 의 timezone: "Asia/Seoul" 또는 "+09:00") — 비우면 이 PC 의 시간대.
  // 해외 멤버도 같은 '오늘' · 주차 · 지연 판정을 보도록 '지금'은 모두 여기서 얻음 (날짜 더하기 등 계산은 시간대와 무관)
  //  프로젝트마다 고를 수 있음(프로젝트 설정 > 기본정보 — projectConfig.timezone), 비우면 app.ini 값
  //  (projectConfig 는 let 이라 만들어지는 중(project-config.js 의 기본 기준일)에는 읽으면 오류 → 그때는 app.ini 값)
  tz() {
    let own = "";
    try { own = (projectConfig && projectConfig.timezone) || ""; } catch (e) { own = ""; }   // debt-ok: 설정을 읽기 전 — 기본 시간대
    return own || (APP_CONFIG.timezone) || "";
  },
  // 지금(또는 d) → 프로젝트 시간대의 [년, 월, 일, 시, 분, 초]
  _fields(d) {
    const tz = this.tz();
    const off = /^(?:UTC|GMT)?([+-])(\d{1,2}):?(\d{2})?$/.exec(tz);
    if (off) {
      const s = new Date(d.getTime() + (off[1] === "-" ? -1 : 1) * (+off[2] * 60 + +(off[3] || 0)) * 60000);
      return [s.getUTCFullYear(), s.getUTCMonth() + 1, s.getUTCDate(), s.getUTCHours(), s.getUTCMinutes(), s.getUTCSeconds()];
    }
    if (tz) {
      try {
        if (!this._fmt || this._fmtTz !== tz) {
          this._fmt = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
          this._fmtTz = tz;
        }
        const p = {};
        this._fmt.formatToParts(d).forEach(x => { p[x.type] = +x.value; });
        return [p.year, p.month, p.day, p.hour % 24, p.minute, p.second];
      } catch (e) { console.warn("[DayUtil] unknown timezone", tz, e); }
    }
    return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()];
  },
  today() { const f = this._fields(new Date()); return this.ymd(f[0], f[1], f[2]); },
  year() { return this._fields(new Date())[0]; },
  // 기록용 시각 "YYYY-MM-DD HH:MM:SS" (프로젝트 시간대) — len 16 이면 분까지
  stamp(len = 19, d = new Date()) { const f = this._fields(d), p = n => String(n).padStart(2, "0"); return `${this.ymd(f[0], f[1], f[2])} ${p(f[3])}:${p(f[4])}:${p(f[5])}`.slice(0, len); },
  // 파일 이름 · 코드에 쓰는 시각 "YYYYMMDDHHMMSS"
  fileStamp(d = new Date()) { return this.stamp(19, d).replace(/[-: ]/g, ""); },
  // 기록된 시각을 보일 때: 세계 표준시 ISO("…T…Z") 면 프로젝트 시간대로 바꾸고, 이미 "YYYY-MM-DD HH:MM" 꼴이면 그대로
  show(v, len = 16) {
    const s = String(v || "");
    if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(s) && !isNaN(Date.parse(s))) return this.stamp(len, new Date(s));
    return s.replace("T", " ").slice(0, len);
  },
  // 기록 시각 비교용: 어느 형식이든(예전 ISO "…T…Z" · "YYYY-MM-DD HH:MM") 프로젝트 시간대 "YYYY-MM-DD HH:MM:SS" 로 — 글자 비교가 시간 순서가 됨
  //  기록 시각은 모두 stamp() 한 형식으로 씀 (서버 common.now_str 와 같음). 예전 자료의 ISO 는 이것으로 읽음
  norm(v) {
    const s = String(v || "");
    if (!s) return "";
    if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(s) && !isNaN(Date.parse(s))) return this.stamp(19, new Date(s));
    const b = s.replace("T", " ");
    return (b + "0000-00-00 00:00:00".slice(b.length)).slice(0, 19);
  },
  // 화면에 잠깐 보이는 시각 "HH:MM:SS"
  clock() { return this.stamp().slice(11); },
  addDays(iso, n) {
    if (!iso) return "";
    const d = this.day(iso);
    d.setDate(d.getDate() + n);
    return this.iso(d);
  },
  // from → to 의 달력 일수 (뒤가 늦으면 +), 읽을 수 없으면 null — 날짜끼리 빼는 곳은 모두 이것만 (서머타임이 있는 곳도 하루 = 1)
  diff(from, to) { const a = this.day(from).getTime(), b = this.day(to).getTime(); return isNaN(a) || isNaN(b) ? null : Math.round((b - a) / 86400000); },
  // 근무일(주말 · 공휴일 뺀 날) — holidays: Set · ["YYYY-MM-DD"] · [{ date }] 모두 받음
  _holidays(h) { return h instanceof Set ? h : new Set((h || []).map(x => typeof x === "string" ? x : x && x.date).filter(Boolean)); },
  isWorkDay(d, holidays) { const w = d.getDay(); return w !== 0 && w !== 6 && !holidays.has(this.iso(d)); },
  // [from, to) 의 근무일 수 (to 는 세지 않음)
  workDays(from, to, holidays) {
    const d = this.day(from), end = this.day(to), hs = this._holidays(holidays);
    let n = 0;
    for (; d < end; d.setDate(d.getDate() + 1)) if (this.isWorkDay(d, hs)) n++;
    return n;
  },
  // iso 에서 근무일 n 일 앞
  workDaysBefore(iso, n, holidays) {
    const d = this.day(iso), hs = this._holidays(holidays);
    if (isNaN(d.getTime())) return "";
    for (let left = n; left > 0;) { d.setDate(d.getDate() - 1); if (this.isWorkDay(d, hs)) left--; }
    return this.iso(d);
  },
  serial(iso) { return this.diff("1899-12-30", iso); },   // 엑셀 날짜 숫자
  rep() { return (projectConfig.reportDate) || this.today(); },
  // 프로젝트 시작 · 종료일 — 아직 정하지 않았거나 날짜가 아니면 기준일이 있는 해의 처음 · 끝
  _iso(v) { return /^\d{4}-\d{2}-\d{2}$/.test(String(v || "").trim()) ? String(v).trim() : ""; },
  prjStart() { return this._iso(projectConfig.projectStartDate) || this.rep().slice(0, 4) + "-01-01"; },
  prjEnd() { return this._iso(projectConfig.projectEndDate) || this.rep().slice(0, 4) + "-12-31"; },
  status(t) { return WBSEngine.getTaskStatus(t, this.rep()); },
  store(key, val) {
    try {
      if (val === undefined) return AppStore.getItem(key);
      AppStore.setItem(key, val);
    } catch (e) { return null; }
    return val;
  },
  // 기준일 기준 마감까지 남은 날 (음수 = 지남)
  daysLeft(iso) { return iso ? this.diff(this.rep(), iso) : null; },
  dueText(iso) {
    const n = this.daysLeft(iso);
    if (n === null) return "";
    if (n < 0) return `${-n}일 지남`;
    if (n === 0) return "오늘 마감";
    return `D-${n}`;
  }
};

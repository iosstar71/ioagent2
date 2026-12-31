const WBSEngine = {
  // 기본 유형은 wbs-presets.js, 선행 Task 계산은 wbs-pred.js, 번호 매기기는 wbs-number.js (같은 객체에 붙임)
  // 이 프로젝트가 쓰는 SDLC 유형 (서브시스템들이 고른 유형 — 개수 제한 없음)
  getActiveSdlcList() {
    if (typeof projectConfig !== "undefined" && Array.isArray(projectConfig.customSdlcTypes) && projectConfig.customSdlcTypes.length > 0) {
      const activeCodes = Array.isArray(projectConfig.activeSdlcCodes) && projectConfig.activeSdlcCodes.length > 0
        ? projectConfig.activeSdlcCodes
        : projectConfig.customSdlcTypes.map(s => s.code);
      const filtered = projectConfig.customSdlcTypes.filter(s => activeCodes.includes(s.code));
      return filtered.length > 0 ? filtered : projectConfig.customSdlcTypes;
    }
    return this.DEFAULT_SDLC_ORDER.map(c => JSON.parse(JSON.stringify(this.DEFAULT_SDLC_PRESETS[c])));
  },

  // 특정 SDLC 코드 조회 (프로젝트 사본 → 기본 정의 → 쓰는 유형 첫째)
  getSdlcSpecByCode(sdlcCode) {
    if (!sdlcCode) return this.getActiveSdlcList()[0] || this.DEFAULT_SDLC_PRESETS.SDLC_WATERFALL;
    if (typeof projectConfig !== "undefined" && Array.isArray(projectConfig.customSdlcTypes)) {
      const target = projectConfig.customSdlcTypes.find(s => s.code === sdlcCode);
      if (target) return target;
    }
    if (this.DEFAULT_SDLC_PRESETS && this.DEFAULT_SDLC_PRESETS[sdlcCode]) {
      return this.DEFAULT_SDLC_PRESETS[sdlcCode];
    }
    const list = this.getActiveSdlcList();
    const found = list.find(s => s.code === sdlcCode);
    if (found) return found;
    return list[0] || this.DEFAULT_SDLC_PRESETS.SDLC_WATERFALL;
  },

  // 표준 산출물 · 산출물 목록의 단계(Phase) 고르기: 기본 단계 + 이 프로젝트가 쓰는 SDLC 유형 · 개선과제 유형의 단계 (한 곳)
  DELIV_PHASES: ["요구사항정의단계", "분석설계단계", "구현단계", "통합테스트단계", "시험검증단계", "이행단계", "안정화단계", "이행안정화단계", "구축단계"],
  delivPhaseOptions() {
    const out = this.DELIV_PHASES.slice(), add = n => { n = String(n || "").trim(); if (n && out.indexOf(n) === -1) out.push(n); };
    this.getActiveSdlcList().forEach(t => (t.phases || []).forEach(ph => add(ph.name)));
    ((typeof projectConfig !== "undefined" && projectConfig && projectConfig.reqSdlcPhases) || []).forEach(ph => add(ph.name));
    return out;
  },

  // 서브시스템에 매핑된 SDLC 스펙 조회
  getSubsystemSdlcSpec(sysName) {
    if (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) {
      const meta = subsystemsMeta.find(m => m.name === sysName || m.code === sysName);
      if (meta && meta.type === "REQ") return null; // 개선타입
      if (meta && meta.sdlcCode) {
        return this.getSdlcSpecByCode(meta.sdlcCode);
      }
    }
    const list = this.getActiveSdlcList();
    return list[0] || this.DEFAULT_SDLC_PRESETS.COMPACT;
  },

  // 서브시스템의 Phase 목록 (SDLC 유형, 개선과제형은 적용한 개선과제 유형의 단계) — 계획 일정 · VOC 단계 매핑 포함
  phasesOfSystem(sysName) {
    const spec = this.getSubsystemSdlcSpec(sysName);
    if (spec) return spec.phases || [];
    return (typeof projectConfig !== "undefined" && projectConfig && projectConfig.reqSdlcPhases) || [];
  },

  // Phase 일정 — 계획 일정을 정하지 않은 Phase 는 WBS 의 그 Phase 행(2레벨) 계획 기간으로 채움
  phaseDatesOf(sysName) {
    const data = typeof wbsData !== "undefined" && Array.isArray(wbsData) ? wbsData : [];
    return this.phasesOfSystem(sysName).map(ph => {
      if (ph.pStart && ph.pEnd) return ph;
      const ts = data.filter(t => t.system === sysName && t.level === 2 && t.pStart && t.pEnd && this.matchTaskToPhase(t, ph, data));
      if (!ts.length) return ph;
      return Object.assign({}, ph, { pStart: ts.map(t => t.pStart).sort()[0], pEnd: ts.map(t => t.pEnd).sort().pop() });
    });
  },

  // VOC 접수일 → 단계 (Metrics.vocStageOf)
  vocStageFor(sysName, date) { return Metrics.vocStageOf(date, this.phaseDatesOf(sysName)); },
  // 단계가 빈 VOC 채우기 (접수 때 정한 · 사람이 고친 단계는 그대로). 채운 건수
  //  자료를 불러온 뒤 계산 단계(SyncManager.afterDataApplied)에서 불러 기준본에 포함 — 저장 안 된 변경으로 보이지 않게
  //  서브시스템마다 단계 일정은 한 번만 구함 (VOC 마다 WBS 전체를 훑지 않게 — 대형 0.3초)
  fillVocStages(list) {
    let n = 0;
    const dates = new Map();
    (list || []).forEach(v => {
      if (!v || v.stage || v.stageManual || !v.regDate) return;
      if (!dates.has(v.system)) dates.set(v.system, this.phaseDatesOf(v.system));
      const st = Metrics.vocStageOf(v.regDate, dates.get(v.system));
      if (st) { v.stage = st; n++; }
    });
    return n;
  },

  // 상위 L2 Task (번호 앞 두 자리 = L2 번호) — 단계 표 · 보고서가 Task × 단계마다 부르므로 목록 하나에 한 번 찾아 두고
  //  다음 이벤트에서 버림 (같은 계산 안에서만 재사용 — 고친 뒤에는 늘 새로)
  _l2Of(task, list) {
    let c = this._l2Cache;
    if (!c || c.list !== list || c.n !== list.length) {
      c = this._l2Cache = { list, n: list.length, map: new Map() };
      list.forEach(d => { if (d && d.level === 2) c.map.set(d.system + "|" + d.id, d); });
      if (typeof setTimeout === "function") setTimeout(() => { if (this._l2Cache === c) this._l2Cache = null; }, 0);
    }
    const m = /^(.*?)(\d+\.\d+)(?:\.\d+)*$/.exec(String(task.id));   // 번호 앞 글자(코드)에 점이 있어도 끝의 숫자 부분만 봄
    return m ? c.map.get(task.system + "|" + m[1] + m[2]) : undefined;
  },

  // 과업이 특정 SDLC 단계에 매칭되는지 판별
  matchTaskToPhase(task, phase, allData) {
    if (!task || !phase) return false;
    const list = allData || (typeof wbsData !== "undefined" ? wbsData : []);
    let searchText = String(task.name || "").toLowerCase();
    // 단계 매핑(L2 의 phaseKey)이 있으면 그것으로만 — 이름은 자유 (phase-map.js). 없을 때만 이름 · 키워드로 추측
    const l2 = task.level === 2 ? task : (task.id && task.level > 2 ? this._l2Of(task, list) : null);
    if (l2 && l2.phaseKey) return l2.phaseKey === String(phase.key || phase.name || "") || l2.phaseKey === phase.name;

    // 부모 L2 과업명도 함께 참조하여 계층 과업 판별
    if (l2 && l2 !== task && l2.name) searchText = (l2.name + " " + searchText).toLowerCase();

    const keywords = Array.isArray(phase.keywords) && phase.keywords.length > 0
      ? phase.keywords
      : [phase.name || ""];

    return keywords.some(k => k && searchText.includes(String(k).toLowerCase().trim()));
  },

  // 단계 칸의 문제 요약 (Phase 진척 매트릭스): 지연 최하위 Task 수 · 기준선보다 가장 많이 밀린 일수
  //  varOf: 기준선 차이 계산 함수 (Baseline.varOf) — 기준선이 없으면 null
  phaseIssues(leaves, reportDateStr, varOf) {
    let delayed = 0, slip = 0;
    (leaves || []).forEach(t => {
      if (this.getTaskStatus(t, reportDateStr).code === "delayed") delayed++;
      const v = varOf ? varOf(t) : null;
      if (v && v > slip) slip = v;
    });
    return { delayed, slip };
  },

  // 서브시스템의 분야(Domain) 조회 헬퍼
  getSubsystemDomain(sysName) {
    const s = (sysName || "").trim();
    if (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) {
      const found = subsystemsMeta.find(m => m.name === s || m.code === s);
      if (found && found.domain) return found.domain.trim();
    }
    return "미지정분야";
  },

  getDayOfWeekText(dateStr) {
    if (!dateStr) return "";
    const days = ["일", "월", "화", "수", "목", "금", "토"];
    const d = DayUtil.day(dateStr);
    if (isNaN(d.getTime())) return "";
    return days[d.getDay()];
  },

  isDateOutOfRange(dateStr, startDateStr, endDateStr) {
    if (!dateStr || !startDateStr || !endDateStr) return false;
    const d = DayUtil.day(dateStr);
    const start = DayUtil.day(startDateStr);
    const end = DayUtil.day(endDateStr);
    return d < start || d > end;
  },

  isHoliday(dateStr, holidays) {
    if (!dateStr) return false;
    const d = DayUtil.day(dateStr);
    if (isNaN(d.getTime())) return false;
    const day = d.getDay();
    if (day === 0 || day === 6) return true;
    return (holidays || []).some(h => h.date === dateStr);
  },

  getNextWorkingDay(dateStr, holidays, maxDateStr = null) {
    if (!dateStr) return "";
    const d = DayUtil.day(dateStr);
    if (isNaN(d.getTime())) return dateStr;

    let guard = 0;
    while (guard < 60) {
      const iso = DayUtil.iso(d);
      if (!this.isHoliday(iso, holidays)) {
        if (maxDateStr && iso > maxDateStr) break;
        return iso;
      }
      d.setDate(d.getDate() + 1);
      guard++;
    }

    const dBack = DayUtil.day(dateStr);
    guard = 0;
    while (guard < 60) {
      const iso = DayUtil.iso(dBack);
      if (!this.isHoliday(iso, holidays)) return iso;
      dBack.setDate(dBack.getDate() - 1);
      guard++;
    }
    return dateStr;
  },

  // 서브시스템 코드 조회 헬퍼
  getSubsystemCode(sysName) {
    const s = (sysName || "").trim();
    if (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) {
      const found = subsystemsMeta.find(m => m.name === s || m.code === s);
      if (found && found.code) return found.code.trim();
    }
    return s;
  },

  // WBS ID Prefix 조합 생성기 (기본 Prefix + 서브시스템 코드 연동 옵션)
  // 번호 앞 글자: 띄어쓰기 · 쉼표는 선행 Task 를 여러 개 적을 때 나누는 글자라 번호에는 _ 로
  idCode(v) { return String(v || "").trim().replace(/[\s,;]+/g, "_").replace(/-+$/, ""); },
  buildWbsIdPrefix(sysName) {
    if (typeof projectConfig === "undefined" || !projectConfig.idPrefixConfig) return "";
    const cfg = projectConfig.idPrefixConfig;
    const parts = [];
    const basePref = this.idCode(cfg.wbsPrefix);
    if (basePref) parts.push(basePref);
    if (cfg.wbsUseSubCode) {
      const subCode = this.idCode(this.getSubsystemCode(sysName));
      if (subCode) parts.push(subCode);
    }
    return parts.length > 0 ? parts.join("-") + "-" : "";
  },

  _uidSeq: 0,
  makeUid() {
    if (typeof GridPaste !== "undefined" && GridPaste.makeUid) return GridPaste.makeUid();
    this._uidSeq = (this._uidSeq + 1) % 100000;
    return "w_" + Date.now().toString(36) + "_" + this._uidSeq.toString(36) + "_" + Math.random().toString(36).slice(2, 6);
  },

  // 예전 행(아직 _uid 없음)의 키: 자료 · 서브시스템 · ID 로 정해진 값 — 여러 PC 가 따로 채워도 같은 값
  //  (Workgroup 체크아웃 3자 비교에서 서로 다른 임의 키 때문에 "둘 다 바뀜"이 생기지 않게). ID 없는 행 · 겹치면 임의 키
  stableUid(seed) {
    let h1 = 0x811c9dc5, h2 = 0x01000193;
    const str = String(seed);
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 16777619) >>> 0;
      h2 = Math.imul(h2 ^ c, 2246822519) >>> 0;
    }
    return "s_" + h1.toString(36) + h2.toString(36);
  },

  ensureUids(data) {
    if (!Array.isArray(data)) return data;
    // 이미 있는 키를 먼저 지킴 (겹치는 두 번째부터 새 키) → 그다음 키 없는 행: 비어 있으면 정해진 값, 이미 쓰였으면 임의 키
    //  (끼워 넣은 새 행이 잠깐 기존 행과 같은 ID 여도 기존 행의 키를 빼앗지 않음 — 선행 Task 연결 유지)
    const seen = new Set();
    data.forEach(it => {
      if (!it || typeof it !== "object" || !it._uid) return;
      if (seen.has(it._uid)) it._uid = this.makeUid();
      seen.add(it._uid);
    });
    data.forEach(it => {
      if (!it || typeof it !== "object" || it._uid) return;
      let u = (it.id !== undefined && it.id !== "") ? this.stableUid(`row|${it.system || ""}|${it.id}`) : this.makeUid();
      if (seen.has(u)) u = this.makeUid();
      it._uid = u; seen.add(u);
    });
    return data;
  },

  // 하위 행 묶음: WBS ID "1.2" 의 하위 = ID 가 "1.2." 로 시작하는 행 (자료 순서 그대로).
  //  행마다 전체를 훑으면 1,000줄에서 계산 한 번에 백만 번 비교 — 한 번 훑어 묶어 두고 꺼내 씀
  descendants(data) {
    const map = new Map();
    data.forEach(d => {
      const id = String(d.id);
      for (let k = id.indexOf("."); k !== -1; k = id.indexOf(".", k + 1)) {
        const pre = id.slice(0, k);
        let a = map.get(pre);
        if (!a) map.set(pre, a = []);
        a.push(d);
      }
    });
    return map;
  },

  markLeafNodes(data, desc) {
    const idx = desc || this.descendants(data);
    data.forEach(item => { item.isLeaf = !idx.has(String(item.id)); });
  },

  // 단계(L1 · L2) 가중치 점검 — 자동 모드에서도 서브시스템 · 단계 몫은 L1 · L2 행의 가중치 칸(형제끼리 비율)으로 정해짐
  //  돌려줌: Map(행 → [{ k, n, m }]) — zero: 0 이라 빠짐(다른 단계가 몫을 가져감) · allZero: 모두 0(기간 비율)
  //  · big: 다른 단계 가운데값의 n 배 넘음 · count: 단계 n 개인데 유형 단계는 m 개 (L1 행에)
  //  phasesOf(서브시스템) 를 주면 단계 수도 봄
  phaseWeightIssues(data, phasesOf) {
    const lv = t => parseInt(t && t.level, 10) || 1;
    const num = t => { const v = parseFloat(t.weight); return isNaN(v) ? 1 : Math.max(0, v); };
    const groups = [];
    let sysG = null, l2G = null, sys = null;
    (data || []).forEach(t => {
      if (!t) return;
      const s = String(t.system || "").trim();
      if (s !== sys) { sys = s; sysG = { sys: s, rows: [] }; groups.push(sysG); l2G = null; }
      if (lv(t) === 1) { sysG.rows.push(t); l2G = { sys: s, rows: [], parent: t }; groups.push(l2G); }
      else if (lv(t) === 2 && l2G) l2G.rows.push(t);
    });
    // 유형 설정의 단계 가중치와 다른 단계 — 보고서 제목은 설정 값, 진척률은 WBS 값이라 어긋남
    const fromType = new Set(), diff = new Map();
    if (phasesOf) new Set(groups.map(g => g.sys)).forEach(k => {
      const l2 = groups.filter(g => g.parent && g.sys === k), w = this.phaseTypeWeights(l2.flatMap(g => g.rows), phasesOf(k));
      if (w) l2.forEach(g => g.rows.forEach(t => fromType.add(t)));
      this.phaseWeightGap(l2.map(g => g.rows), w).forEach((v, t) => diff.set(t, v));
    });
    const out = new Map(), add = (t, x) => { if (!out.has(t)) out.set(t, []); out.get(t).push(x); };
    groups.forEach(g => {
      const ws = g.rows.map(num), pos = ws.filter(w => w > 0);
      if (g.rows.length >= 2) {
        if (!pos.length) g.rows.forEach(t => add(t, { k: "allZero" }));
        else g.rows.forEach((t, i) => { if (ws[i] === 0) add(t, { k: "zero" }); });
        if (pos.length >= 3) {
          const sorted = pos.slice().sort((a, b) => a - b), med = sorted[Math.floor((sorted.length - 1) / 2)];
          g.rows.forEach((t, i) => { if (med > 0 && ws[i] > med * 3 && !fromType.has(t)) add(t, { k: "big", n: Math.round(ws[i] / med) }); });
        }
      }
      if (g.parent && phasesOf) {
        const m = (phasesOf(g.sys) || []).length;
        if (m && g.rows.length && g.rows.length !== m) add(g.parent, { k: "count", n: g.rows.length, m });
      }
    });
    diff.forEach((w, t) => add(t, { k: "type", w }));
    return out;
  },

  // Task 가중치(점수) 점검 — 엑셀에서 다른 뜻의 「가중치」를 복사해 온 경우 (자동 모드, 번호 · 계산이 끝난 자료로)
  //  점수는 소요일수에 곱하는 값(보통 1)이라, 비율(%)이나 일수를 넣으면 진척률이 틀어짐
  //  돌려줌: Map(행 → [{ k, n }]) — share: 상위 하나 아래의 합이 100 (비율로 보임) · days: 소요일수와 같은 값 (두 번 곱해짐) · bigScore: 그 서브시스템 가운데값의 n 배
  scoreIssues(data) {
    const out = new Map(), rows = (data || []).filter(Boolean), leaf = t => t.isLeaf && (parseInt(t.level, 10) || 1) > 2;
    if (this.weightMode() === "MANUAL") return out;
    const add = (t, x) => { if (!out.has(t)) out.set(t, [x]); }, days = t => t._effDays || this.taskDays(t), bySys = new Map();
    const desc = this.descendants(rows);
    rows.forEach(p => {
      const kids = (desc.get(String(p.id)) || []).filter(leaf), ws = kids.map(t => this.scoreOf(t));
      if (kids.length < 2 || Math.max(...ws) < 5 || ws.filter(w => w === 1).length * 2 >= ws.length) return;
      if (Math.abs(ws.reduce((a, b) => a + b, 0) - 100) <= 0.5) kids.forEach(t => add(t, { k: "share" }));
    });
    rows.filter(leaf).forEach(t => { const s = String(t.system || "").trim(); if (!bySys.has(s)) bySys.set(s, []); bySys.get(s).push(t); });
    bySys.forEach(list => {
      const odd = list.filter(t => this.scoreOf(t) > 1), same = odd.filter(t => this.scoreOf(t) === days(t));
      if (same.length >= 3 && same.length >= odd.length * 0.8) same.forEach(t => add(t, { k: "days" }));
      const pos = list.map(t => this.scoreOf(t)).filter(w => w > 0).sort((a, b) => a - b), med = pos[Math.floor((pos.length - 1) / 2)];
      if (med > 0) list.forEach(t => { if (this.scoreOf(t) > med * 5) add(t, { k: "bigScore", n: Math.round(this.scoreOf(t) / med) }); });
    });
    return out;
  },

  _cfg() { return (typeof projectConfig !== "undefined" && projectConfig) || {}; },
  _subs() { return (typeof subsystemsMeta !== "undefined" && subsystemsMeta) || []; },
  // 사업관리(PMO) 서브시스템인가 — 관리 업무라 요구사항이 없음 → 요구사항별 진척에서 뺌
  isMgmtSystem(sys) {
    const m = this._subs().find(x => x.name === sys) || {};
    return m.sdlcCode === "SDLC_PMO" || String(m.code || sys || "").trim().toUpperCase() === "PMO";
  },

  // 기준일이 속한 주차(주 시작 요일 기준)의 시작·종료일
  getWeekRange(dateStr, weekStartDayArg) {
    const d = new Date(dateStr + "T00:00:00");
    const wsd = parseInt(weekStartDayArg, 10);
    const target = isNaN(wsd) ? 1 : wsd;
    const start = new Date(d);
    while (start.getDay() !== target) start.setDate(start.getDate() - 1);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    return { start: DayUtil.iso(start), end: DayUtil.iso(end) };
  },

  // 프로젝트 주차(Weeks) 목록 생성 헬퍼
  getProjectWeeks(projectStartDate, projectEndDate, weekStartDayArg) {
    const sDate = DayUtil.day(projectStartDate || `${DayUtil.today().slice(0, 4)}-01-01`);
    const eDate = DayUtil.day(projectEndDate || `${DayUtil.today().slice(0, 4)}-12-31`);
    const weekStartDay = parseInt(weekStartDayArg !== undefined ? weekStartDayArg : 5, 10);
    const targetStartDay = isNaN(weekStartDay) ? 5 : weekStartDay;

    const firstWeekStart = new Date(sDate);
    while (firstWeekStart.getDay() !== targetStartDay) {
      firstWeekStart.setDate(firstWeekStart.getDate() - 1);
    }

    const weeks = [];
    const cur = new Date(firstWeekStart);
    let wIdx = 1;
    // 한도는 날짜를 잘못 넣었을 때 화면이 멈추지 않게 (약 20년)
    while ((cur <= eDate || weeks.length < 4) && wIdx <= 1100) {
      const curEnd = new Date(cur);
      curEnd.setDate(curEnd.getDate() + 6);
      const isoStart = DayUtil.iso(cur);
      const isoEnd = DayUtil.iso(curEnd);
      weeks.push({
        weekNum: wIdx,
        // [Workgroup] 주차 표시는 기준정보의 주차 표시 방식(WeekFmt)을 따름 — weekNum 은 프로젝트 순번 그대로 (주간보고 ID)
        label: typeof WeekFmt !== "undefined" ? WeekFmt.label(isoStart) : `${wIdx}주차`,
        fullLabel: `${typeof WeekFmt !== "undefined" ? WeekFmt.label(isoStart) : cur.getFullYear() + "년 " + wIdx + "주차"} (${isoStart} ~ ${isoEnd})`,
        startDate: isoStart,
        endDate: isoEnd,
        year: cur.getFullYear()
      });
      cur.setDate(cur.getDate() + 7);
      wIdx++;
    }
    return weeks;
  },

  addDays(dateStr, days) {
    return DayUtil.addDays(dateStr, days);
  },
};

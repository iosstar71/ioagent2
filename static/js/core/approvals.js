// =============================================================================
// 승인 공통 — 정의 표 한 곳 + 규칙 (docs/design/PLAN_approval.md)
//  Workgroup 서버(server/approvals.py)도 이 파일의 표시(APPROVAL-JSON) 사이 JSON 을 그대로 읽음 (권한 표 PERM-JSON 과 같은 방식)
//  규칙 함수는 서버 역할 두 곳(SimpleL LocalBackend.save · Workgroup store.save)과 화면이 같이 씀 — Python 쪽은 approvals.py, 같은 결과는 공통 시험 사례로 확인
//
//  modes  프로젝트 설정 「승인 방식」 → 대상마다 누가 승인하나 (PM · PMO · ANY = 둘 중 한 명). 빠진 대상은 승인 없음
//  kinds  승인 대상 — 승인 기록은 대상 항목 자신의 칸(field 상태 + stamp 칸)에 둠
//         key · list · match  어느 자료의 어느 목록에서 무엇으로 한 건을 찾나 (list 가 없으면 자료 자체가 목록)
//         field · plain        상태 칸 · 비었을 때의 뜻 (기준선: 없음 = 바로 확정한 것)
//         wait · ok · no · off   승인 대기 · 승인 · 반려 · 요청 취소 의 값
//         stamp                승인자가 함께 적는 칸 (누가 · 언제 · 사유)
//         marks                대상 번호(match)마다 다른 자료의 행에 적어 둔 값 — fields 칸이 { 번호: 값 } (기준선: Task 마다 그때의 일정 · 가중치)
//  start  새 프로젝트(빈 설정)의 승인 방식 — 프로젝트를 복사해 만들면 원본의 방식
//  처음 값(새 프로젝트): approvalMode = start — 예전 프로젝트(approvalMode 없음)는 예전 「PM 단독 기준선 확정」 체크로 읽음 (mode)
// =============================================================================
var APPROVALS = /*APPROVAL-JSON*/{
  "start": "off",
  "modes": {
    "off": {},
    "pmo": {"baseline": "PMO"}
  },
  "kinds": {
    "baseline": {"key": "projectConfig", "list": "baselines", "match": "no", "field": "status", "plain": "confirmed",
                 "wait": "draft", "ok": "confirmed", "no": "rejected", "off": "withdrawn",
                 "stamp": ["decidedBy", "decidedAt", "decideReason"],
                 "marks": {"key": "wbsData", "fields": ["bHist", "bW"]}}
  }
}/*APPROVAL-JSON*/;

var Approvals = {
  ROLES: { PM: ["PM"], PMO: ["PMO"], ANY: ["PM", "PMO"] },
  // 승인 방식 — 예전 자료는 「PM 단독 기준선 확정」(baselinePmSolo) 체크로 읽음: 체크 = 승인 안 씀, 아니면 PMO 승인 (그때의 동작 그대로)
  mode(cfg) {
    const m = (cfg || {}).approvalMode;
    return APPROVALS.modes[m] ? m : ((cfg || {}).baselinePmSolo ? "off" : "pmo");
  },
  // 이 대상을 승인할 역할 — 승인 없음 · 그 역할의 멤버가 프로젝트에 없으면 [] (승인할 사람이 없음 = 바로 확정)
  approvers(kind, cfg, roles) {
    const who = APPROVALS.modes[this.mode(cfg)][kind];
    return who ? this.ROLES[who].filter(r => (roles || []).indexOf(r) !== -1) : [];
  },
  // 이 사람이 바꾸면 승인 요청이 되나 (승인자 본인이 고치면 바로 반영 = 직접 처리. 관리자도 PM 처럼 요청)
  needs(kind, cfg, roles, role) {
    const a = this.approvers(kind, cfg, roles);
    return a.length > 0 && a.indexOf(role) === -1;
  },
  // 승인 · 반려를 할 수 있나 — 승인할 사람이 없을 때(승인 안 씀으로 바꿈 · PMO 를 뺌) 남은 대기 건은 PM · 관리자가 처리
  canDecide(kind, cfg, roles, role) {
    const a = this.approvers(kind, cfg, roles);
    return (a.length ? a : ["PM", "SYS_ADMIN"]).indexOf(role) !== -1;
  },
  status(kind, item) { const k = APPROVALS.kinds[kind]; return (item && item[k.field]) || k.plain; },
  items(kind, value) {
    const k = APPROVALS.kinds[kind], v = k.list ? (value || {})[k.list] : value;
    return Array.isArray(v) ? v.filter(x => x && typeof x === "object") : [];
  },
  waiting(kind, value) { const k = APPROVALS.kinds[kind]; return this.items(kind, value).filter(x => x[k.field] === k.wait); },
  // 이 사람이 할 수 있는 상태 바꾸기 [전, 후] — 요청자(그 자료를 고칠 수 있는 사람): 요청 취소, 승인자: 승인 · 반려
  moves(kind, decider) {
    const k = APPROVALS.kinds[kind];
    return [[k.wait, k.off]].concat(decider ? [[k.wait, k.ok], [k.wait, k.no]] : []);
  },
  _move(kind, before, after, decider) {
    const s0 = this.status(kind, before), s1 = this.status(kind, after);
    return this.moves(kind, decider).some(m => m[0] === s0 && m[1] === s1);
  },
  _diffKeys(a, b) { return [...new Set(Object.keys(a || {}).concat(Object.keys(b || {})))].filter(f => JSON.stringify(a[f]) !== JSON.stringify(b[f])); },
  // 서버 역할의 승인 확인 — 자료를 고칠 수 있는 사람(PM)의 저장: 승인 없이 승인된 값이 되는 바꾸기를 막음. "" = 통과, 아니면 까닭
  //  새 항목: 승인이 필요하면 대기로만 (필요 없는 사람은 그대로 — 파일 · 복원에 대기 건이 들어 있을 수 있음) / 상태 바꾸기: moves 에 있는 것만 / 승인이 필요하면 지우기 · 결정이 끝난 항목 고치기 금지
  gate(kind, cfg, roles, role, incoming, stored) {
    const k = APPROVALS.kinds[kind], need = this.needs(kind, cfg, roles, role), decider = this.canDecide(kind, cfg, roles, role);
    const inc = this.items(kind, incoming), old = this.items(kind, stored), byKey = new Map(old.map(x => [String(x[k.match]), x]));
    if (need && old.some(x => !inc.some(y => String(y[k.match]) === String(x[k.match])))) return "remove";
    for (const x of inc) {
      const b = byKey.get(String(x[k.match])), s1 = this.status(kind, x);
      if (!b) { if (need && s1 !== k.wait) return "new"; continue; }
      if (this.status(kind, b) !== s1 && !this._move(kind, b, x, decider)) return "status";
      if (need && this.status(kind, b) !== k.wait && this._diffKeys(b, x).length) return "edit";   // 승인된 뒤 날짜 · 사유 · 가중치만 바꾸면 승인받은 것과 달라짐
    }
    return "";
  },
  // 자료를 고칠 권한이 없는 승인자(PMO)의 저장: 승인 · 반려와 그 기록 칸만 바뀌었나 — 그러면 서버는 그 목록만 받고 나머지는 저장본 그대로
  decisionOnly(kind, cfg, roles, role, incoming, stored) {
    if (!this.canDecide(kind, cfg, roles, role)) return false;
    const k = APPROVALS.kinds[kind], a = this.items(kind, incoming), b = this.items(kind, stored);
    if (a.length !== b.length || JSON.stringify(a) === JSON.stringify(b)) return false;
    const keep = [k.field].concat(k.stamp);
    return a.every((x, i) => JSON.stringify(x) === JSON.stringify(b[i])
      || (this._move(kind, b[i], x, true) && this.status(kind, x) !== k.off && this._diffKeys(x, b[i]).every(f => keep.indexOf(f) !== -1)));
  },
  // 승인이 필요한 사람의 저장: 이미 결정된 대상(기준선)이 행에 적어 둔 값은 저장본 그대로 둠 → { rows, n: 되돌린 행 수 }
  //  승인 대기 중인 것도 그 자료를 고칠 수 없는 사람(manage = false — PL)은 못 바꿈. 행을 지우는 것은 막지 않음
  //  행 찾기 = _uid(다른 서브시스템으로 옮겨도), 없으면 사라진 행의 번호(엑셀로 갈아 끼운 행 — Baseline.carry 와 같음). 못 찾은 새 행에는 결정된 값을 넣을 수 없음
  keepMarks(kind, cfg, roles, role, manage, incoming, storedPart, storedAll) {
    const k = APPROVALS.kinds[kind], nos = this.items(kind, cfg).filter(x => !manage || this.status(kind, x) !== k.wait).map(x => String(x[k.match]));
    if (!Array.isArray(incoming) || !nos.length || !this.needs(kind, cfg, roles, role)) return { rows: incoming, n: 0 };
    const list = v => (Array.isArray(v) ? v : []).filter(r => r && typeof r === "object"), same = (a, b) => JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b);
    const here = new Set(list(incoming).map(r => r._uid).filter(Boolean)), byUid = new Map(list(storedAll).filter(r => r._uid).map(r => [r._uid, r]));
    const byId = new Map(list(storedPart).filter(r => !here.has(r._uid)).map(r => [String(r.id), r]));
    let n = 0;
    const rows = incoming.map(r => {
      if (!r || typeof r !== "object") return r;
      const was = (r._uid && byUid.get(r._uid)) || byId.get(String(r.id)) || {};
      let out = r;
      k.marks.fields.forEach(f => {
        const now = r[f] || {}, old = was[f] || {}, bad = nos.filter(no => !same(now[no], old[no]));
        if (!bad.length) return;
        const v = Object.assign({}, now);
        bad.forEach(no => { if (old[no] === undefined) delete v[no]; else v[no] = old[no]; });
        out = out === r ? Object.assign({}, r) : out;
        if (Object.keys(v).length) out[f] = v; else delete out[f];
      });
      if (out !== r) n++;
      return out;
    });
    return { rows, n };
  },
  // 이 자료(key)의 행에 값을 적어 두는 승인 대상들
  marksOf(key) { return Object.keys(APPROVALS.kinds).filter(n => (APPROVALS.kinds[n].marks || {}).key === key); },
  // 이 자료(key)에 걸린 승인 대상들
  kindsOf(key) { return Object.keys(APPROVALS.kinds).filter(n => APPROVALS.kinds[n].key === key); },
  // 저장본에 이 대상 목록만 바꿔 넣은 값 (decisionOnly 로 받은 저장)
  withList(kind, stored, incoming) {
    const k = APPROVALS.kinds[kind];
    return k.list ? Object.assign({}, stored, { [k.list]: incoming[k.list] }) : incoming;
  }
};
window.APPROVALS = APPROVALS;
window.Approvals = Approvals;

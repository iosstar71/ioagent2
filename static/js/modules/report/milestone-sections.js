// =============================================================================
// 종합보고서 — 새 절(장표) 그리기 (MilestoneDeck.EXTRA) · 목차
// -----------------------------------------------------------------------------
//  K = build() 가 넘기는 도구: c(모은 자료) · O(제목 · 구성) · head16 · secHead · drawTable · man(직접 작성 자리) · CLR …
//  자리 좌표: 16:9 (13.333 × 7.5in), 본문 y 1.12 ~ 7.0, 왼쪽 0.35 / 오른쪽 6.72 단
//  직접 작성 칸: K.man("열쇠", "작성 예") — projectConfig.reportInputs[열쇠] 가 있으면 그 값, 없으면 [직접 작성 필요] 예: …
// =============================================================================
MilestoneDeck.EXTRA = {
  // ---- 공통 도구 ----
  _slide(K, title, km, fill) {
    const els = K.head16(title, km);
    fill(els);
    K.slides.push({ name: title, els });
  },
  // 줄 수에 맞춘 높이의 표 (maxH 를 넘는 행은 다음 장 (계속) 으로) — 그린 표의 아래 y 를 돌려줌
  _tbl(K, els, x, y, w, headers, rows, ratios, o = {}, maxH = 5.6) {
    const list = rows.length ? rows : [["-"].concat(headers.slice(1).map((h, i) => (i === 0 ? "등록된 자료가 없습니다" : "")))];
    return K.drawTable(els, x, y, w, Math.min(maxH, 0.32 + list.length * (o.rh || 0.30)), headers, list, ratios, Object.assign({}, o, { maxH }));
  },
  _note(K, els, x, y, w, h, text) {
    els.push(K.R(x, y, w, h, K.CLR.MAN_BG, { line: K.CLR.MAN_BD, lineW: 0.8 }));
    els.push(K.T(x + 0.12, y + 0.06, w - 0.24, h - 0.12, K.linesP(text, 7.8, { color: K.CLR.MAN_FG }), { tight: true }));
  },
  _get(name) { const v = DataRegistry.get(name); return Array.isArray(v) ? v.filter(x => x && typeof x === "object") : []; },
  _ref(K) { return K.c.refDate; },

  // ---- 목차 ----
  toc(K, plan) {
    const els = K.head16("목차", `${K.O.title} — ${plan.chapters.length}개 장 · ${plan.chapters.reduce((a, ch) => a + ch.items.length, 0)}개 절`);
    const half = Math.ceil(plan.chapters.length / 2), cols = [plan.chapters.slice(0, half), plan.chapters.slice(half)];
    cols.forEach((chs, ci) => {
      let y = 1.25;
      const x = ci ? 6.85 : 0.55, w = 5.9;
      chs.forEach(ch => {
        const pg = ch.items[0] ? ch.items[0].page : "";
        els.push(K.R(x, y + 0.05, 0.06, 0.24, K.CLR.DIV_L));
        els.push(K.T(x + 0.14, y, w - 0.8, 0.34, [K.p(`${ch.no}. ${ch.name}`, 12.5, { bold: true, color: K.CLR.INK })], { anchor: "ctr", tight: true }));
        els.push(K.T(x + w - 0.7, y, 0.7, 0.34, [K.p(String(pg), 10.5, { bold: true, color: K.CLR.INK, align: "r" })], { anchor: "ctr", tight: true }));
        y += 0.36;
        ch.items.forEach(it => {
          els.push(K.T(x + 0.34, y, w - 1.0, 0.26, [K.p(`${it.num}  ${it.label}`, 9.2, { color: K.CLR.BODY })], { anchor: "ctr", tight: true }));
          els.push(K.T(x + w - 0.7, y, 0.7, 0.26, [K.p(String(it.page || ""), 9.0, { color: K.CLR.MUTE, align: "r" })], { anchor: "ctr", tight: true }));
          y += 0.26;
        });
        els.push(K.R(x, y + 0.06, w, 0.01, K.CLR.LINE));
        y += 0.16;
      });
    });
    return { name: "목차", els };
  },

  // ---- 사업 범위 ----
  scope(K) {
    const c = K.c, metas = this._get("subsystemsMeta");
    this._slide(K, "사업 범위", `${c.order.length}개 서브시스템 · 요구사항 ${c.reqs.length}건 — 대상 업무와 범위 밖 항목을 함께 확정`, els => {
      K.secHead(els, 0.35, 1.12, 7.6, "대상 서브시스템 · 업무 범위", { badge: "서브시스템 자동" });
      this._tbl(K, els, 0.35, 1.40, 7.6, ["서브시스템", "업무 영역", "구축 유형", "가중치", "요구사항", "주요 범위"],
        c.subStats.map(s => { const m = metas.find(x => (x.name || x.code) === s.code) || {};
          return [s.code, s.domain, m.type === "REQ" ? "개선과제" : "신규 구축", s.weight, `${s.reqs.length}건`, s.desc || K.man(`scope.${s.code}`, `${s.domain} 주요 기능 · 대상 공장/부서`)]; }),
        [0.9, 1.1, 0.9, 0.7, 0.75, 3.25], { aligns: ["ctr", "ctr", "ctr", "ctr", "ctr", "l"], size: 7.4 }, 5.5);
      K.secHead(els, 8.2, 1.12, 4.78, "범위 밖 · 전제 조건", { manual: true });
      this._note(K, els, 8.2, 1.40, 4.78, 2.6, "• " + K.man("scope.out", "HW · 네트워크 인프라 구매는 고객사 별도 발주") + "\n• " + K.man("scope.premise", "기준정보는 고객사가 오픈 4주 전까지 확정"));
      K.secHead(els, 8.2, 4.18, 4.78, "연계 시스템", { manual: true });
      this._note(K, els, 8.2, 4.46, 4.78, 2.5, "• " + K.man("scope.if", "ERP(SAP) 생산오더 · 자재 / 그룹웨어 결재 / 설비 PLC"));
    });
  },

  // ---- 기대효과 · 목표 KPI (완료: KPI 달성 · 성과) ----
  kpi(K) {
    const done = K.typeId === "completion";
    const ex = [["생산", "작업지시 처리 시간", "30분", "5분"], ["품질", "검사 성적서 작성 시간", "2시간", "자동"], ["설비", "설비 가동률 (OEE)", "68%", "75%"], ["관리", "주간 실적 집계", "수작업 1일", "실시간"]];
    this._slide(K, done ? "KPI 달성 · 사업 성과" : "기대효과 · 목표 KPI",
      done ? "착수 때 정한 목표 KPI 대비 실적과 정성 성과" : "사업으로 얻을 정량 KPI 목표와 정성 기대효과", els => {
        K.secHead(els, 0.35, 1.12, 12.63, done ? "정량 KPI 목표 대비 실적" : "정량 목표 KPI", { manual: true });
        const head = done ? ["구분", "지표", "착수 시점(As-Is)", "목표", "실적", "달성"] : ["구분", "지표", "현재(As-Is)", "목표(To-Be)", "측정 방법"];
        const rows = ex.map(([g, n, a, b], i) => done
          ? [g, K.man(`kpi.${i + 1}.name`, n), K.man(`kpi.${i + 1}.asis`, a), K.man(`kpi.${i + 1}.goal`, b), K.man(`kpi.${i + 1}.result`, b), K.man(`kpi.${i + 1}.rate`, "달성")]
          : [g, K.man(`kpi.${i + 1}.name`, n), K.man(`kpi.${i + 1}.asis`, a), K.man(`kpi.${i + 1}.goal`, b), K.man(`kpi.${i + 1}.how`, "시스템 로그 월 평균")]);
        this._tbl(K, els, 0.35, 1.40, 12.63, head, rows, done ? [0.8, 2.6, 1.6, 1.6, 1.6, 1.0] : [0.8, 2.8, 1.8, 1.8, 2.4], { size: 7.6, aligns: ["ctr", "l", "ctr", "ctr", "ctr", "ctr"] }, 3.2);
        K.secHead(els, 0.35, 4.75, 12.63, done ? "정성 성과" : "정성 기대효과", { manual: true });
        this._note(K, els, 0.35, 5.03, 12.63, 1.9, "• " + K.man(done ? "kpi.qual.result" : "kpi.qual", "현장 실적 실시간 공유로 생산 · 품질 부서 간 의사결정 속도 향상") + "\n• " + K.man(done ? "kpi.qual.result2" : "kpi.qual2", "종이 · 엑셀 보고 제거로 데이터 신뢰성 확보"));
      });
  },

  // ---- 추진 전략 · 방법론 (단계 · 기간 · 산출물은 자동) ----
  method(K) {
    const c = K.c, std = this._get("standardDeliverablesMeta");
    const phases = [];
    c.wbs.filter(t => t.level === 2 && t.pStart && t.pEnd).forEach(t => {
      let ph = phases.find(x => x.name === t.name);
      if (!ph) { ph = { name: t.name, s: t.pStart, e: t.pEnd, sys: new Set() }; phases.push(ph); }
      ph.s = ph.s < t.pStart ? ph.s : t.pStart; ph.e = ph.e > t.pEnd ? ph.e : t.pEnd; ph.sys.add(t.system);
    });
    phases.sort((a, b) => a.s.localeCompare(b.s));
    this._slide(K, "추진 전략 · 방법론", `${phases.length}개 단계 폭포수 · 개선과제 병행 — 단계별 산출물로 관문 관리`, els => {
      K.secHead(els, 0.35, 1.12, 8.3, "단계(Phase) · 기간 · 주요 산출물", { badge: "WBS · 산출물 자동" });
      this._tbl(K, els, 0.35, 1.40, 8.3, ["단계", "기간", "서브시스템", "주요 산출물"],
        phases.map(ph => [ph.name, `${ph.s.slice(5)} ~ ${ph.e.slice(5)}`, [...ph.sys].join(" · "),
          std.filter(d => d.phase === ph.name || String(d.phase || "").indexOf(ph.name.replace(/단계$/, "")) === 0).map(d => d.name)]).map(r => r.slice(0, 3).concat(r[3].slice(0, 3).concat(K.restText(r[3], 3) || []).join(", ") || "-")),
        [1.6, 1.3, 1.6, 3.8], { aligns: ["l", "ctr", "ctr", "l"], size: 7.3 }, 5.5);
      K.secHead(els, 8.9, 1.12, 4.08, "추진 전략", { manual: true });
      this._note(K, els, 8.9, 1.40, 4.08, 5.5, "• " + K.man("method.s1", "핵심 라인(1공장) 시범 적용 후 전 공장 확산") + "\n\n• " + K.man("method.s2", "표준 패키지 우선 · 커스터마이징 최소화") + "\n\n• " + K.man("method.s3", "현업 Key-User 상주 참여로 요건 조기 확정"));
    });
  },

  // ---- 추진 조직 · R&R (멤버 · 담당 자동) ----
  org(K) {
    const users = this._get("projectUsers").map(u => Object.assign({}, u, ProjectManager.userAssignment(u))).filter(u => !u.admin);
    const order = { PM: 0, LEAD: 1, MEMBER: 2 };
    users.sort((a, b) => (order[a.role] - order[b.role]) || String(a.subsystem).localeCompare(String(b.subsystem)));
    this._slide(K, "추진 조직 · 역할과 책임(R&R)", `수행 조직 ${users.length}명 — PM · 서브시스템 PL 중심의 책임 체계`, els => {
      K.secHead(els, 0.35, 1.12, 7.6, "수행 조직 · 역할", { badge: "멤버 자동" });
      this._tbl(K, els, 0.35, 1.40, 7.6, ["역할", "이름", "담당 서브시스템", "소속", "책임 범위"],
        users.map(u => [AuthManager.roleLabel(u.role), u.name || u.empNo, u.subsystem || "-", u.dept || "-",
          u.role === "PM" ? "사업 총괄 · 일정 · 품질 · 위험 관리" : u.role === "LEAD" ? `${u.subsystem} 설계 · 개발 총괄` : `${u.subsystem} 개발 · 테스트`]),
        [0.7, 1.2, 1.2, 1.9, 2.6], { aligns: ["ctr", "ctr", "ctr", "l", "l"], size: 7.3 }, 5.5);
      K.secHead(els, 8.2, 1.12, 4.78, "고객사 조직 · 의사결정 체계", { manual: true });
      this._note(K, els, 8.2, 1.40, 4.78, 5.5, "• 사업 책임자: " + K.man("org.owner", "생산본부장") + "\n• 주관 부서: " + K.man("org.dept", "DX추진팀") + "\n• 현업 Key-User: " + K.man("org.keyuser", "서브시스템별 1명 (생산 · 품질 · 설비)") + "\n• 의사결정: " + K.man("org.decision", "주간 공정회의 → 월간 운영위원회"));
    });
  },

  // ---- 투입 인력 (월별 MM, 서브시스템별) ----
  staffing(K) {
    const rows = StaffList.visible(), ref = Metrics.monthKey(this._ref(K)), sums = Metrics.staffSums(rows, ref), f2 = v => Metrics.mm(v).toFixed(2);
    const done = K.typeId === "completion", kick = K.typeId === "kickoff";
    const title = MilestoneDeck.label("staffing", K.typeId);
    const { all, mon: months } = StaffList.monthsAround(ref, 24);
    this._slide(K, title, kick ? `${sums.people}명 · 총 계획 ${f2(sums.plan)} MM` : `${sums.people}명 · ${ref} 까지 계획 ${f2(sums.planToRef)} · 실적 ${f2(sums.actualToRef)} MM`, els => {
      if (!rows.length) { this._note(K, els, 0.35, 1.40, 12.63, 1.0, "[직접 작성 필요] 투입 인력 메뉴에 등록된 인력이 없습니다 — [관리 > 투입 인력] 에서 등록하면 자동으로 채워집니다."); return; }
      K.secHead(els, 0.35, 1.12, 12.63, "월별 투입 공수 (MM)", { badge: "투입 인력 자동" });
      const head = ["구분"].concat(months.map(k => k.slice(2).replace("-", "."))).concat([months.length < all.length ? "전체 합계" : "합계"]);
      const mrow = (label, f) => [label].concat(months.map(k => (f === "actual" && k > ref) ? "" : f2((sums.byMonth[k] || {})[f] || 0))).concat([f2(sums[f])]);
      const mr = kick ? [mrow("계획", "plan")] : [mrow("계획", "plan"), mrow("실적", "actual")];
      this._tbl(K, els, 0.35, 1.40, 12.63, head, mr, [1.0].concat(months.map(() => 0.62)).concat([0.8]), { size: months.length > 14 ? 6.2 : 7.0 }, 1.2);
      K.secHead(els, 0.35, 2.55, 12.63, "서브시스템별 투입", { badge: "투입 인력 자동" });
      const subs = [...new Set(StaffList.ordered(rows).map(r => r.subsystem || "-"))];
      const sr = subs.map(sname => {
        const L = rows.filter(r => (r.subsystem || "-") === sname), s = Metrics.staffSums(L, ref);
        return kick ? [sname, `${s.people}명`, [...new Set(L.map(r => r.name))].join(", "), f2(s.plan)]
          : [sname, `${s.people}명`, [...new Set(L.map(r => r.name))].join(", "), f2(s.plan), f2(s.planToRef), f2(s.actualToRef), done ? f2(s.actual) : `${Metrics.f1(s.planToRef ? Metrics.achv(s.planToRef, s.actualToRef) : 0)}%`];
      });
      this._tbl(K, els, 0.35, 2.83, 12.63, kick ? ["서브시스템", "인원", "투입 인력", "총 계획 MM"] : ["서브시스템", "인원", "투입 인력", "총 계획", "누계 계획", "누계 실적", done ? "최종 실적" : "실적/계획"],
        sr, kick ? [1.0, 0.7, 6.0, 1.2] : [1.0, 0.6, 4.6, 0.9, 0.9, 0.9, 0.9], { aligns: ["ctr", "ctr", "l", "ctr", "ctr", "ctr", "ctr"], size: 7.4 }, 4.1);
    });
  },

  // ---- 사업 관리 방안 ----
  mgmt(K) {
    const ex = [["품질 관리", "단계 말 품질 점검 · 산출물 동료 검토", "단계 종료 시"], ["위험 관리", "위험 식별 · 등급 · 대응 계획, 주간 공정회의에서 추적", "매주"],
      ["형상 · 변경 관리", "소스 형상관리(Git) · 변경 요청은 CR 로 승인 후 반영", "수시"], ["보안 관리", "개발 PC 보안 · 개인정보 비식별 · 반출 통제", "상시"], ["일정 관리", "WBS 기준선 대비 진척 · 지연 만회 계획", "매주"]];
    this._slide(K, "사업 관리 방안 (품질 · 위험 · 형상 · 보안)", "관리 영역별 방법 · 주기 · 책임", els => {
      K.secHead(els, 0.35, 1.12, 12.63, "관리 영역별 방안", { manual: true });
      this._tbl(K, els, 0.35, 1.40, 12.63, ["관리 영역", "관리 방안", "주기", "책임"],
        ex.map(([a, b, cyc], i) => [a, K.man(`mgmt.${i + 1}`, b), K.man(`mgmt.${i + 1}.cycle`, cyc), K.man(`mgmt.${i + 1}.owner`, "PM")]), [1.4, 6.6, 1.4, 1.4], { aligns: ["ctr", "l", "ctr", "ctr"], size: 7.6, rh: 0.46 }, 5.4);
    });
  },

  // ---- 보고 · 회의 체계 (회의 목록 자동) ----
  comm(K) {
    const ref = this._ref(K), mt = this._get("meetingsData").filter(m => !Metrics.isCancel(m)).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const recent = mt.filter(m => m.date <= ref).slice(-6).concat(mt.filter(m => m.date > ref).slice(0, 4));
    this._slide(K, "보고 · 회의 체계", `정례 보고 체계와 최근 · 예정 회의 ${recent.length}건`, els => {
      K.secHead(els, 0.35, 1.12, 6.15, "보고 · 회의 체계", { manual: true });
      this._tbl(K, els, 0.35, 1.40, 6.15, ["회의체", "주기", "참석", "주요 안건"], [
        ["주간 공정회의", "매주", K.man("comm.w.who", "PM · PL · 고객 PMO"), "진척 · 지연 · 이슈"],
        ["월간 운영위원회", "매월", K.man("comm.m.who", "사업 책임자 · PM"), "범위 · 예산 · 의사결정"],
        ["단계 보고회", "착수 · 중간 · 완료", K.man("comm.s.who", "경영진 · 현업 부서장"), "단계 결과 승인"],
        ["실무 협의", "수시", "서브시스템 PL · 현업", "요건 · 설계 확정"]], [1.3, 1.1, 1.9, 1.85], { aligns: ["ctr", "ctr", "l", "l"], size: 7.4, rh: 0.40 }, 3.0);
      K.secHead(els, 6.72, 1.12, 6.26, "최근 · 예정 회의", { badge: "회의 자동" });
      this._tbl(K, els, 6.72, 1.40, 6.26, ["일자", "회의", "서브시스템", "상태"],
        recent.map(m => [m.date || "-", m.title || "-", m.system || "-", m.date > ref ? "예정" : "완료"]).concat(K.moreRow([["", mt.length - recent.length]])), [0.9, 3.4, 1.0, 0.8], { aligns: ["ctr", "l", "ctr", "ctr"], size: 7.3 }, 5.5);
    });
  },

  // ---- 단계별 진척 · 기준선 대비 ----
  progress(K) {
    const c = K.c, leaves = c.wbs.filter(t => t.isLeaf);
    const shifted = leaves.filter(t => t.bEnd && t.pEnd && t.pEnd > t.bEnd);
    this._slide(K, "단계별 진척 · 기준선 대비 일정", `전체 계획 ${Metrics.f1(c.totalPlan)}% · 실적 ${Metrics.f1(c.totalAct)}% · 기준선보다 늦어진 Task ${shifted.length}건`, els => {
      K.secHead(els, 0.35, 1.12, 6.15, "서브시스템별 진척", { badge: "WBS 자동" });
      this._tbl(K, els, 0.35, 1.40, 6.15, ["서브시스템", "계획", "실적", "달성률", "지연 Task", "상태"],
        c.subStats.map(s => [s.code, `${Metrics.f1(s.pProg)}%`, `${Metrics.f1(s.aProg)}%`, `${Metrics.f1(s.rate)}%`, `${s.delayed.length}건`, s.status]), [1.1, 0.8, 0.8, 0.8, 0.9, 0.8], { size: 7.6 }, 3.2);
      const ph = c.wbs.filter(t => t.level === 2);
      K.secHead(els, 6.72, 1.12, 6.26, "단계(Phase)별 진척", { badge: "WBS 자동" });
      this._tbl(K, els, 6.72, 1.40, 6.26, ["서브시스템", "단계", "기간", "계획", "실적"],
        ph.map(t => [t.system, t.name, `${String(t.pStart || "").slice(5)} ~ ${String(t.pEnd || "").slice(5)}`, `${Metrics.f1(t.pProg)}%`, `${Metrics.f1(t.aProg)}%`]),
        [0.9, 1.9, 1.3, 0.7, 0.7], { aligns: ["ctr", "l", "ctr", "ctr", "ctr"], size: 7.0, rh: 0.27 }, 5.5);
      K.secHead(els, 0.35, 4.85, 6.15, "기준선 대비 늦어진 Task", { badge: "기준선 자동" });
      this._tbl(K, els, 0.35, 5.13, 6.15, ["WBS ID", "Task", "기준선 종료", "현재 계획 종료"],
        K.cut(shifted, 5, t => [t.id, t.name, t.bEnd, t.pEnd]), [0.9, 2.9, 1.15, 1.2], { aligns: ["ctr", "l", "ctr", "ctr"], size: 7.2, rh: 0.28 }, 1.85);
    });
  },

  // ---- 요구사항 추적 · 이행 ----
  rtm(K) {
    const c = K.c, done = K.typeId === "completion";
    const linked = r => c.wbs.filter(t => t.isLeaf && String(t.reqId || "") === String(r.id));
    const rows = c.subStats.map(s => {
      const L = s.reqs, withW = L.filter(r => linked(r).length), avg = L.length ? L.reduce((a, r) => { const w = linked(r); return a + (w.length ? w.reduce((x, t) => x + (parseFloat(t.aProg) || 0), 0) / w.length : 0); }, 0) / L.length : 0;
      return [s.code, `${L.length}건`, `${s.reqsDone}건`, `${s.reqsProg}건`, `${L.length - s.reqsDone - s.reqsProg}건`, `${withW.length}건`, L.length ? `${Metrics.f1(avg)}%` : "-", Metrics.pctText(s.reqsDone, L.length)];
    });
    const tot = c.reqs.length, tDone = c.reqs.filter(r => Metrics.isDone(r)).length;
    this._slide(K, MilestoneDeck.label("rtm", K.typeId), `요구사항 ${tot}건 중 완료 ${tDone}건 (${Metrics.pctText(tDone, tot)}) — WBS 연계로 이행 추적`, els => {
      K.secHead(els, 0.35, 1.12, 12.63, "서브시스템별 요구사항 이행", { badge: "요구사항 · WBS 자동" });
      this._tbl(K, els, 0.35, 1.40, 12.63, ["서브시스템", "요구사항", "완료", "진행", "대기 · 보류", "WBS 연계", "연계 Task 실적", done ? "이행률" : "완료율"], rows, [1.2, 1, 1, 1, 1, 1, 1.2, 1], { size: 7.6 }, 2.6);
      K.secHead(els, 0.35, 4.2, 12.63, "미완료 요구사항", { badge: "요구사항 자동" });
      const open = c.reqs.filter(r => !Metrics.isDone(r));
      this._tbl(K, els, 0.35, 4.48, 12.63, ["ID", "서브시스템", "요구사항", "우선순위", "상태", "연계 Task 실적"],
        K.cut(open, 8, r => { const w = linked(r); return [r.id, r.system, r.name, r.priority || "-", r.status || "-", w.length ? `${Metrics.f1(w.reduce((x, t) => x + (parseFloat(t.aProg) || 0), 0) / w.length)}%` : "연계 없음"]; }),
        [1.1, 1, 5.2, 0.9, 0.9, 1.3], { aligns: ["ctr", "ctr", "l", "ctr", "ctr", "ctr"], size: 7.3, rh: 0.27 }, 2.5);
    });
  },

  // ---- 변경 관리 (추가 요구사항) ----
  change(K) {
    const cr = K.c.reqs.filter(r => r.origin === "추가" || String(r.id || "").startsWith("CR-"));
    this._slide(K, "변경 관리 (추가 요구사항)", `추가 요구사항 ${cr.length}건 — 완료 ${cr.filter(r => Metrics.isDone(r)).length}건 · 진행 ${cr.filter(r => Metrics.isProg(r)).length}건`, els => {
      K.secHead(els, 0.35, 1.12, 12.63, "추가 요구사항(CR) 목록", { badge: "요구사항 자동" });
      this._tbl(K, els, 0.35, 1.40, 12.63, ["ID", "서브시스템", "내용", "등록일", "수용", "상태"],
        cr.map(r => [r.id, r.system, r.name, r.addedDate || "-", r.accept || "-", r.status || "-"]),
        [1.1, 1, 6.1, 1.0, 0.8, 0.8], { aligns: ["ctr", "ctr", "l", "ctr", "ctr", "ctr"], size: 7.4 }, 4.2);
      K.secHead(els, 0.35, 5.75, 12.63, "변경 영향 · 승인 사항", { manual: true });
      this._note(K, els, 0.35, 6.03, 12.63, 0.95, "• " + K.man("change.impact", "CR 3건 반영으로 MES 개발 1주 연장 — 일정 · 비용 영향 없음 (버퍼 내 흡수)"));
    });
  },

  // ---- 산출물 현황 ----
  deliv(K) {
    const ref = this._ref(K), list = this._get("deliverablesData"), std = this._get("standardDeliverablesMeta");
    const phases = [...new Set(list.map(d => d.phase).concat(std.map(d => d.phase)).filter(Boolean))];
    const isDone = d => Metrics.DELIV_DONE.indexOf(d.status) !== -1;
    const rows = phases.map(ph => { const L = list.filter(d => d.phase === ph), late = L.filter(d => !isDone(d) && d.dueDate && d.dueDate < ref).length;
      return [ph, `${std.filter(d => d.phase === ph).length}종`, `${L.length}건`, `${L.filter(isDone).length}건`, `${L.filter(d => Metrics.DELIV_ING.indexOf(d.status) !== -1).length}건`, late ? `지연 ${late}건` : "정상"]; });
    const tot = list.length, dn = list.filter(isDone).length;
    this._slide(K, "산출물 현황", `산출물 ${tot}건 중 완료 ${dn}건 (${Metrics.pctText(dn, tot)})`, els => {
      K.secHead(els, 0.35, 1.12, 6.15, "단계별 산출물", { badge: "산출물 자동" });
      this._tbl(K, els, 0.35, 1.40, 6.15, ["단계", "표준", "등록", "완료", "작성 · 검토", "상태"], rows, [1.9, 0.7, 0.7, 0.7, 0.9, 0.9], { aligns: ["l"], size: 7.3 }, 5.5);
      K.secHead(els, 6.72, 1.12, 6.26, "미완료 산출물", { badge: "산출물 자동" });
      this._tbl(K, els, 6.72, 1.40, 6.26, ["서브시스템", "산출물", "계획일", "상태"],
        list.filter(d => !isDone(d)).sort((a, b) => String(a.dueDate).localeCompare(String(b.dueDate))).map(d => [d.system || "-", d.name || "-", d.dueDate || "-", d.status || "-"]),
        [0.9, 3.4, 0.9, 0.9], { aligns: ["ctr", "l", "ctr", "ctr"], size: 7.2 }, 5.5);
    });
  },

  // ---- 이슈 · Action Item (중간보고) ----
  action(K) {
    const ref = this._ref(K), items = [];
    this._get("meetingsData").forEach(m => (m.actionItems || []).forEach(a => { if (!Metrics.isDel(a)) items.push(a); }));
    const open = items.filter(a => !Metrics.isDone(a));
    this._slide(K, "이슈 · Action Item 현황", `회의 Action Item ${items.length}건 중 미완료 ${open.length}건 · 기한 지남 ${open.filter(a => a.dueDate && a.dueDate < ref).length}건`, els => {
      K.secHead(els, 0.35, 1.12, 12.63, "미완료 Action Item", { badge: "회의 자동" });
      this._tbl(K, els, 0.35, 1.40, 12.63, ["ID", "서브시스템", "내용", "담당자", "완료 예정일", "상태"],
        open.map(a => [a.id, a.system || "-", a.title || "-", Who.name(a.owner) || "-", a.dueDate || "-", a.dueDate && a.dueDate < ref ? "지연" : (a.status || "진행")]),
        [1.3, 1, 5.6, 1.3, 1.0, 0.8], { aligns: ["ctr", "ctr", "l", "ctr", "ctr", "ctr"], size: 7.4 }, 5.5);
    });
  },

  // ---- 품질 점검 결과 ----
  quality(K) {
    this._slide(K, "품질 점검 결과", "단계별 품질 점검 지적 사항과 조치 결과", els => {
      K.secHead(els, 0.35, 1.12, 12.63, "점검 결과", { manual: true });
      this._tbl(K, els, 0.35, 1.40, 12.63, ["점검 구분", "일자", "점검 대상", "지적", "조치 완료", "결과"], [
        ["설계 단계 점검", K.man("q.1.date", "2027-04-20"), K.man("q.1.target", "화면 · 인터페이스 설계서"), K.man("q.1.n", "12건"), K.man("q.1.done", "12건"), K.man("q.1.result", "적합")],
        ["개발 단계 점검", K.man("q.2.date", "2027-07-15"), K.man("q.2.target", "소스 코드 품질 · 단위 테스트"), K.man("q.2.n", "8건"), K.man("q.2.done", "7건"), K.man("q.2.result", "조건부 적합")],
        ["오픈 전 점검", K.man("q.3.date", "2027-10-20"), K.man("q.3.target", "통합 테스트 · 이행 계획"), K.man("q.3.n", "5건"), K.man("q.3.done", "5건"), K.man("q.3.result", "적합")]
      ], [1.5, 1.2, 3.4, 1.0, 1.0, 1.2], { aligns: ["ctr", "ctr", "l", "ctr", "ctr", "ctr"], size: 7.6, rh: 0.42 }, 2.4);
      K.secHead(els, 0.35, 4.2, 12.63, "주요 지적 사항 · 개선", { manual: true });
      this._note(K, els, 0.35, 4.48, 12.63, 2.4, "• " + K.man("q.issue1", "예외 처리 누락 화면 6본 — 공통 오류 처리 모듈 적용으로 개선") + "\n• " + K.man("q.issue2", "인터페이스 재처리 기준 미정 — ERP 연계 재전송 규칙 확정"));
    });
  },

  // ---- 테스트 결과 ----
  test(K) {
    const ref = this._ref(K), all = K.c.vocs.concat(this._get("defectData").filter(d => !Metrics.isDel(d)));
    const d = Metrics.defectStats(all, ref), patches = this._get("patchData");
    const bySys = K.c.order.map(sname => { const s = Metrics.defectStats(all.filter(x => x.system === sname), ref); return [sname, `${s.total}건`, `${s.closed}건`, `${s.open}건`, `${s.severeOpen}건`, s.rateText]; });
    this._slide(K, "테스트 결과 (단위 · 통합 · 인수)", `결함 ${d.total}건 · 조치 ${d.closed}건 · 미결 ${d.open}건 (심각 ${d.severeOpen}건) · 조치율 ${d.rateText} · 패치 ${patches.length}건`, els => {
      K.secHead(els, 0.35, 1.12, 6.15, "서브시스템별 결함 조치", { badge: "결함 자동" });
      this._tbl(K, els, 0.35, 1.40, 6.15, ["서브시스템", "결함", "조치", "미결", "심각 미결", "조치율"], bySys, [1.2, 0.8, 0.8, 0.8, 0.9, 0.8], { size: 7.6 }, 3.0);
      K.secHead(els, 6.72, 1.12, 6.26, "판정별 집계", { badge: "결함 자동" });
      this._tbl(K, els, 6.72, 1.40, 6.26, ["판정", "전체", "미결"], (Metrics.DEFECT_JUDGES || []).map(j => [j, `${d.byJudge[j] || 0}건`, `${d.openByJudge[j] || 0}건`]), [2.4, 1, 1], { size: 7.6 }, 3.0);
      K.secHead(els, 0.35, 4.6, 12.63, "테스트 단계별 결과", { manual: true });
      this._tbl(K, els, 0.35, 4.88, 12.63, ["단계", "기간", "시나리오", "통과", "판정"], [
        ["단위 테스트", K.man("t.unit.period", "07.01 ~ 08.15"), K.man("t.unit.n", "420건"), K.man("t.unit.pass", "418건"), K.man("t.unit.r", "통과")],
        ["통합 테스트", K.man("t.int.period", "09.01 ~ 10.10"), K.man("t.int.n", "180건"), K.man("t.int.pass", "176건"), K.man("t.int.r", "조건부 통과")],
        ["인수 테스트(UAT)", K.man("t.uat.period", "10.15 ~ 10.31"), K.man("t.uat.n", "60건"), K.man("t.uat.pass", "60건"), K.man("t.uat.r", "승인")]], [1.6, 1.6, 1.3, 1.3, 1.4], { size: 7.4, rh: 0.36 }, 1.6);
    });
  },

  // ---- 성능 · 보안 · 데이터 이관 점검 ----
  check(K) {
    this._slide(K, "성능 · 보안 · 데이터 이관 점검", "오픈 판정 기준 대비 점검 결과", els => {
      K.secHead(els, 0.35, 1.12, 12.63, "점검 항목 · 기준 · 결과", { manual: true });
      this._tbl(K, els, 0.35, 1.40, 12.63, ["구분", "점검 항목", "기준", "결과", "판정"], [
        ["성능", K.man("chk.perf", "주요 화면 응답 시간 (동시 200명)"), K.man("chk.perf.std", "3초 이내"), K.man("chk.perf.r", "평균 1.4초"), K.man("chk.perf.j", "적합")],
        ["보안", K.man("chk.sec", "취약점 점검 · 권한 · 개인정보"), K.man("chk.sec.std", "고위험 0건"), K.man("chk.sec.r", "고위험 0 · 중위험 2건 조치"), K.man("chk.sec.j", "적합")],
        ["데이터 이관", K.man("chk.mig", "기준정보 · 미결 오더 이관"), K.man("chk.mig.std", "정합성 100%"), K.man("chk.mig.r", "리허설 3회 · 100%"), K.man("chk.mig.j", "적합")],
        ["장애 대응", K.man("chk.dr", "백업 · 복구 · 비상 전환"), K.man("chk.dr.std", "2시간 내 복구"), K.man("chk.dr.r", "모의 훈련 1시간 20분"), K.man("chk.dr.j", "적합")]
      ], [1.2, 3.6, 2.0, 3.2, 1.0], { aligns: ["ctr", "l", "ctr", "l", "ctr"], size: 7.6, rh: 0.5 }, 3.0);
      K.secHead(els, 0.35, 4.75, 12.63, "후속 조치", { manual: true });
      this._note(K, els, 0.35, 5.03, 12.63, 1.9, "• " + K.man("chk.follow", "중위험 2건은 안정화 기간 중 패치 — 11월 2주 완료 예정"));
    });
  },

  // ---- 교육 · 운영 이관 (착수 · 중간 = 계획, 완료 = 실적) ----
  edu(K) {
    const done = K.typeId === "completion", t = MilestoneDeck.label("edu", K.typeId);
    const ex = [["사용자 교육", "현업 사용자 (3개 공장)", "10월 2~3주", "집합 교육 + 매뉴얼", "180명 수료"], ["관리자 교육", "현업 Key-User · 관리자", "10월 1주", "실습", "24명 수료"],
      ["운영자 교육", "고객사 IT 운영팀", "11월 1주", "인수인계 세션", "6명"], ["운영 이관", "운영 매뉴얼 · 장애 대응 절차", "11월 4주", "이관 점검표", "이관 완료"], ["안정화 지원", "합동 상황실 운영", "오픈 후 4주", "상주 지원", "장애 3건 처리"]];
    this._slide(K, t, done ? "교육 · 운영 이관 계획 대비 실적" : "오픈 정착을 위한 교육 · 운영 이관 계획", els => {
      K.secHead(els, 0.35, 1.12, 12.63, done ? "교육 · 이관 실적" : "교육 · 이관 계획", { manual: true });
      const head = done ? ["구분", "대상", "일정", "방법", "실적"] : ["구분", "대상", "일정", "방법"];
      this._tbl(K, els, 0.35, 1.40, 12.63, head, ex.map(([g, who, when, how, res], i) => done
        ? [g, K.man(`edu.${i + 1}.who`, who), K.man(`edu.${i + 1}.when`, when), K.man(`edu.${i + 1}.how`, how), K.man(`edu.${i + 1}.result`, res)]
        : [g, K.man(`edu.${i + 1}.who`, who), K.man(`edu.${i + 1}.when`, when), K.man(`edu.${i + 1}.how`, how)]),
        done ? [1.3, 3.2, 1.6, 2.2, 2.0] : [1.3, 4.0, 2.0, 3.0], { aligns: ["ctr", "l", "ctr", "l", "l"], size: 7.6, rh: 0.44 }, 3.4);
      K.secHead(els, 0.35, 5.0, 12.63, done ? "이관 후 운영 체계" : "운영 이관 기준", { manual: true });
      this._note(K, els, 0.35, 5.28, 12.63, 1.65, "• " + K.man(done ? "edu.after" : "edu.criteria", done ? "1차 지원: 고객사 IT 운영팀 / 2차: 수행사 하자보수 창구 (평일 09~18시)" : "운영 매뉴얼 · 장애 대응 절차 승인, 운영자 실습 3회 완료 시 이관"));
    });
  },

  // ---- 잔여 이슈 · 하자보수 ----
  residual(K) {
    const ref = this._ref(K), all = K.c.vocs.concat(this._get("defectData").filter(d => !Metrics.isDel(d)));
    const openDef = Metrics.defectStats(all, ref).list.filter(v => !["완료", "설명 종결", "설명종결"].includes(v.status));
    const openVoc = Metrics.vocOpen(K.c.vocs);
    this._slide(K, "잔여 이슈 · 하자보수 계획", `미결 결함 ${openDef.length}건 · 미결 VOC ${openVoc.length}건 · 지연 Task ${K.c.allDelayed.length}건`, els => {
      K.secHead(els, 0.35, 1.12, 12.63, "잔여 이슈", { badge: "결함 · VOC · WBS 자동" });
      const vocs = openVoc.filter(v => !openDef.includes(v)), late = K.c.allDelayed;
      const rows = openDef.slice(0, 6).map(v => [v.id, v.system, "결함", v.title || "-", v.dueDate || "-"])
        .concat(vocs.slice(0, 4).map(v => [v.id, v.system, "VOC", v.title || "-", v.dueDate || "-"]))
        .concat(late.slice(0, 3).map(t => [t.id, t.system, "지연 Task", t.name, t.pEnd || "-"]))
        .concat(K.moreRow([["결함", openDef.length - 6], ["VOC", vocs.length - 4], ["지연 Task", late.length - 3]]));
      this._tbl(K, els, 0.35, 1.40, 12.63, ["ID", "서브시스템", "구분", "내용", "목표일"], rows, [1.2, 1, 1, 7, 1.2], { aligns: ["ctr", "ctr", "ctr", "l", "ctr"], size: 7.3, rh: 0.27 }, 3.9);
      K.secHead(els, 0.35, 5.5, 12.63, "하자보수 계획", { manual: true });
      this._note(K, els, 0.35, 5.78, 12.63, 1.15, "• 기간: " + K.man("res.period", "검수 후 12개월 무상 하자보수") + "\n• 창구 · 대응: " + K.man("res.sla", "전용 창구 · 장애 등급별 4시간 / 1일 / 3일 내 조치"));
    });
  },

  // ---- 교훈 ----
  lessons(K) {
    this._slide(K, "교훈 (Lessons Learned)", "다음 사업에 반영할 잘된 점과 개선할 점", els => {
      K.secHead(els, 0.35, 1.12, 6.15, "잘된 점", { manual: true });
      this._note(K, els, 0.35, 1.40, 6.15, 5.5, "• " + K.man("ll.good1", "현업 Key-User 상주로 요건 변경 최소화") + "\n\n• " + K.man("ll.good2", "주간 기준선 비교로 지연 조기 발견"));
      K.secHead(els, 6.72, 1.12, 6.26, "개선할 점", { manual: true });
      this._note(K, els, 6.72, 1.40, 6.26, 5.5, "• " + K.man("ll.bad1", "설비 연계 테스트 환경을 더 일찍 확보") + "\n\n• " + K.man("ll.bad2", "기준정보 정제 일정을 설계 단계에 포함"));
    });
  },

  // ---- 검수 요청 ----
  accept(K) {
    const list = this._get("deliverablesData"), dn = list.filter(d => Metrics.DELIV_DONE.indexOf(d.status) !== -1).length;
    const req = K.c.reqs, rDone = req.filter(r => Metrics.isDone(r)).length;
    this._slide(K, "검수 요청 · 승인 사항", `요구사항 완료 ${rDone}/${req.length}건 · 산출물 완료 ${dn}/${list.length}건 — 최종 검수 요청`, els => {
      K.secHead(els, 0.35, 1.12, 6.15, "검수 대상 · 현황", { badge: "자동 + 작성" });
      this._tbl(K, els, 0.35, 1.40, 6.15, ["구분", "현황"], [
        ["요구사항 이행", `${rDone} / ${req.length}건 (${Metrics.pctText(rDone, req.length)})`],
        ["산출물 제출", `${dn} / ${list.length}건 (${Metrics.pctText(dn, list.length)})`],
        ["공정 실적", `${Metrics.f1(K.c.totalAct)}% (계획 ${Metrics.f1(K.c.totalPlan)}%)`],
        ["검수 요청일", K.man("acc.date", "2027-12-20")],
        ["검수 방법", K.man("acc.how", "산출물 검토 + 인수 테스트 결과 확인")]], [1.6, 4.55], { aligns: ["ctr", "l"], size: 7.8, rh: 0.42 }, 3.0);
      K.secHead(els, 6.72, 1.12, 6.26, "승인 요청 사항", { manual: true });
      this._note(K, els, 6.72, 1.40, 6.26, 5.5, "• " + K.man("acc.req1", "최종 산출물 승인 및 검수 확인서 발급") + "\n\n• " + K.man("acc.req2", "하자보수 개시일 확정 (검수 승인일 기준)") + "\n\n• " + K.man("acc.req3", "고도화(2단계) 과제 범위 협의 일정"));
    });
  }
};

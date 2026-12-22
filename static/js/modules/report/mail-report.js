// =============================================================================
// 주간보고 메일 본문 생성 · 복사 (정형 진척/요건/VOC/결함/패치 + 서술형 서브시스템 보고)
// - [정형] 프로젝트명/기간/주차 → 통합·분야·서브시스템별 진척률 → 요구사항·VOC·결함 → 패치 현황
// - [서술형] 서브시스템별 WBS Task(금주·차주) · VOC · 테스트 결함 · 회의(실적·계획) · 패치(실적·계획) 통합 서술
// =============================================================================

var MailReport = {
  _tone: "casual", // "casual" (일상 메일체) | "formal" (간결 보고체)

  _resolveWeek(weekNum) {
    if (weekNum) return parseInt(weekNum, 10);
    if (typeof WeeklyReportManager !== "undefined" && WeeklyReportManager.listWeek) return parseInt(WeeklyReportManager.listWeek, 10);
    if (typeof ExecReport !== "undefined" && typeof ExecReport.week === "function") return ExecReport.week();
    if (typeof WeeklyReportManager !== "undefined" && typeof WeeklyReportManager.getAllWeeks === "function") {
      const ws = WeeklyReportManager.getAllWeeks();
      if (ws && ws.length) return ws[ws.length - 1].weekNum;
    }
    return 1;
  },

  _activePhaseOf(wbs, sys, refDate) {
    const phases = wbs.filter(t => t && t.system === sys && t.level === 2);
    if (!phases.length) return "진행 중";
    const byDate = phases.filter(ph => ph.pStart && ph.pEnd && ph.pStart <= refDate && ph.pEnd >= refDate);
    if (byDate.length) return byDate.map(p => p.name).join(" · ");
    const byProg = phases.filter(ph => {
      const a = Math.round(parseFloat(ph.aProg) || 0);
      return a > 0 && a < 100;
    });
    if (byProg.length) return byProg.map(p => p.name).join(" · ");
    if (phases.every(ph => (parseFloat(ph.aProg) || 0) >= 100)) return "전체 완료";
    return phases[0].name + " (착수 전)";
  },

  _collect(weekNum) {
    const cfg = (typeof projectConfig !== "undefined" && projectConfig) ? projectConfig : {};
    const subs = (typeof subsystemsMeta !== "undefined" && Array.isArray(subsystemsMeta)) ? subsystemsMeta : [];
    const wbs = (typeof wbsData !== "undefined" && Array.isArray(wbsData)) ? wbsData : [];
    const reqs = (typeof reqMasterData !== "undefined" && Array.isArray(reqMasterData)) ? reqMasterData.filter(r => r && r.status !== "삭제") : [];
    const vocs = (typeof vocData !== "undefined" && Array.isArray(vocData)) ? vocData.filter(v => v && v.status !== "삭제") : [];
    const defDirect = (typeof defectData !== "undefined" && Array.isArray(defectData)) ? defectData.filter(d => d && d.status !== "삭제") : [];
    const mtgs = (typeof meetingsData !== "undefined" && Array.isArray(meetingsData)) ? meetingsData : [];
    const refDate = cfg.reportDate || DayUtil.today();
    const startDate = cfg.projectStartDate || `${refDate.slice(0, 4)}-01-01`;
    const endDate = cfg.projectEndDate || `${refDate.slice(0, 4)}-12-31`;
    const projName = cfg.projectName || "프로젝트";
    const wn = this._resolveWeek(weekNum);

    let wObj = null, nextWObj = null, integ = null, pmRep = null, sysReps = {};
    if (typeof WeeklyReportManager !== "undefined" && typeof WeeklyReportManager.getAllWeeks === "function") {
      const weeks = WeeklyReportManager.getAllWeeks() || [];
      wObj = weeks.find(w => w.weekNum === wn) || weeks[weeks.length - 1] || null;
      if (wObj) {
        nextWObj = weeks.find(w => w.weekNum === (wObj.weekNum + 1)) || null;
        try { integ = WeeklyReportManager.buildWeekIntegrated(wObj.weekNum); } catch (e) { integ = null; }
        try { pmRep = WeeklyReportManager._findSaved(wObj, "ALL", "") || null; } catch (e) { pmRep = null; }
        subs.forEach(s => {
          const nm = s.name || s.code;
          try {
            const r = WeeklyReportManager._findSaved(wObj, "SYS", nm);
            if (r) sysReps[nm] = r;
          } catch (e) {}
        });
      }
    }
    const wkStart = (wObj && wObj.startDate) || refDate;
    const wkEnd = (wObj && wObj.endDate) || refDate;
    const nxtStart = (nextWObj && nextWObj.startDate) || (integ && integ.nextStartDate) || wkEnd;
    const nxtEnd = (nextWObj && nextWObj.endDate) || (integ && integ.nextEndDate) || "";
    const wkShort = `W${String(wObj ? wObj.weekNum : wn).padStart(2, "0")}`;
    const wkRange = (wkStart && wkEnd) ? `${wkStart} ~ ${wkEnd}` : refDate;
    const wkLabel = (integ && integ.weekLabel) || (wObj && wObj.fullLabel) || `${refDate.slice(0, 4)}년 ${wn}주차 (${wkRange})`;

    // 최근 2주 회의 실적 기준일
    const refMs = new Date(wkEnd || refDate).getTime();
    const recentStart = isFinite(refMs) ? DayUtil.addDays(String(wkEnd || refDate).slice(0, 10), -14) : "";

    // 테스트 결함 통합 (defectData + 구형 vocData 내 결함, ID 중복 제거)
    const defMap = new Map();
    defDirect.forEach(d => { if (d && d.id) defMap.set(d.id, d); else if (d) defMap.set("D_" + defMap.size, d); });
    vocs.filter(v => v.vocType === "결함" || v.category === "버그").forEach(v => {
      if (v.id && !defMap.has(v.id)) defMap.set(v.id, v);
    });
    const allDefects = Array.from(defMap.values());
    const vocOnlyAll = vocs.filter(v => v.vocType !== "결함" && v.category !== "버그");

    const order = subs.length ? subs.map(s => s.name || s.code) : Array.from(new Set(wbs.map(t => t.system).filter(Boolean)));
    const subRows = order.map(sys => {
      const meta = subs.find(s => (s.name || s.code) === sys) || {};
      const lv1 = wbs.find(t => t.system === sys && t.level === 1);
      const leaves = wbs.filter(t => t.system === sys && t.isLeaf);
      const pProg = lv1 ? Math.round(parseFloat(lv1.pProg) || 0) : (leaves.length ? Math.round(leaves.reduce((a, t) => a + (parseFloat(t.pProg) || 0), 0) / leaves.length) : 0);
      const aProg = lv1 ? Math.round(parseFloat(lv1.aProg) || 0) : (leaves.length ? Math.round(leaves.reduce((a, t) => a + (parseFloat(t.aProg) || 0), 0) / leaves.length) : 0);
      const rate = pProg > 0 ? Math.round((aProg / pProg) * 100) : (aProg > 0 ? 100 : 100);
      const delayed = leaves.filter(t => t.status === "지연" || (t.pEnd && t.pEnd < refDate && (parseFloat(t.aProg) || 0) < 100));
      const rep = sysReps[sys] || null;

      const sReqs = reqs.filter(r => r.system === sys);
      const reqDone = sReqs.filter(r => r.status === "완료").length;
      const reqProg = sReqs.filter(r => r.status === "진행").length;
      const reqWait = Math.max(0, sReqs.length - reqDone - reqProg);

      const sVocs = vocOnlyAll.filter(v => v.system === sys);
      const vocDone = sVocs.filter(v => v.status === "완료" || v.status === "요구 반영").length;
      const vocOpen = sVocs.filter(v => v.status !== "완료" && v.status !== "요구 반영" && v.status !== "보류");

      const sDefs = allDefects.filter(d => d.system === sys);
      const defDone = sDefs.filter(d => d.status === "완료").length;
      const defOpen = sDefs.filter(d => d.status !== "완료");

      // 회의: 금주/최근 실적(완료·진행중) & 차주 예정(예정)
      const isMyMtg = m => m && (m.system === sys || (sys === "PMO" && m.system === "ALL"));
      const mtgsCur = mtgs.filter(m => isMyMtg(m) && m.status !== "예정" && (!recentStart || (m.date && m.date >= recentStart && m.date <= wkEnd)));
      const mtgsNext = mtgs.filter(m => isMyMtg(m) && (m.status === "예정" || (m.date && m.date > wkEnd && (!nxtEnd || m.date <= nxtEnd))));

      // 패치: 금주 진행/완료 & 이후 예정
      const pWk = (typeof SimplePatch !== "undefined" && typeof SimplePatch.forWeek === "function")
        ? SimplePatch.forWeek(wkStart, wkEnd, [sys])
        : { current: [], planned: [] };

      const curTasks = (rep && Array.isArray(rep.currentWeekTasks) && rep.currentWeekTasks.length)
        ? rep.currentWeekTasks.map(t => `${t.name}(${Math.round(parseFloat(t.aProg) || 0)}%)`)
        : leaves.filter(t => t.status === "진행중" || (t.aEnd && t.aEnd >= recentStart && t.aEnd <= wkEnd)).slice(0, 3).map(t => `${t.name}(${Math.round(parseFloat(t.aProg) || 0)}%)`);
      const nextTasks = (rep && Array.isArray(rep.nextWeekTasks) && rep.nextWeekTasks.length)
        ? rep.nextWeekTasks.map(t => t.name)
        : leaves.filter(t => t.status !== "완료").slice(0, 3).map(t => t.name);
      const curPhase = this._activePhaseOf(wbs, sys, refDate);

      return {
        code: sys, domain: meta.domain || "공통", pm: meta.pm || (lv1 && lv1.owner) || "",
        weight: parseFloat(meta.weight) || Math.round(100 / Math.max(1, order.length)),
        pProg, aProg, rate, curPhase, delayed,
        reqs: sReqs, reqDone, reqProg, reqWait,
        vocs: sVocs, vocDone, vocOpen,
        defs: sDefs, defDone, defOpen,
        mtgsCur, mtgsNext,
        patchesCur: pWk.current || [], patchesPlan: pWk.planned || [],
        curSummary: (rep && rep.currentWeekSummary) ? String(rep.currentWeekSummary).trim() : "",
        nextSummary: (rep && rep.nextWeekSummary) ? String(rep.nextWeekSummary).trim() : "",
        issuesNotes: (rep && rep.issuesNotes) ? String(rep.issuesNotes).trim() : "",
        curTasks, nextTasks
      };
    });

    const domainNames = Array.from(new Set(subRows.map(s => s.domain)));
    const domainRows = domainNames.map(dom => {
      const list = subRows.filter(s => s.domain === dom);
      const dw = list.reduce((a, b) => a + b.weight, 0) || list.length;
      const pProg = Math.round(list.reduce((a, b) => a + b.pProg * b.weight, 0) / dw);
      const aProg = Math.round(list.reduce((a, b) => a + b.aProg * b.weight, 0) / dw);
      const rate = pProg > 0 ? Math.round((aProg / pProg) * 100) : (aProg > 0 ? 100 : 100);
      const phases = Array.from(new Set(list.map(s => s.curPhase).filter(Boolean))).join(", ");
      return { domain: dom, pProg, aProg, rate, curPhase: phases || "진행 중", subs: list };
    });

    const wSum = subRows.reduce((s, x) => s + x.weight, 0) || 100;
    const totalPlan = Math.round(subRows.reduce((s, x) => s + x.pProg * x.weight, 0) / wSum);
    const totalAct = Math.round(subRows.reduce((s, x) => s + x.aProg * x.weight, 0) / wSum);
    const totalRate = totalPlan > 0 ? Math.round((totalAct / totalPlan) * 1000) / 10 : 100;
    const totalPhase = Array.from(new Set(subRows.map(s => s.curPhase).filter(Boolean))).slice(0, 3).join(", ") || "진행 중";

    const reqTot = reqs.length;
    const reqDoneTot = reqs.filter(r => r.status === "완료").length;
    const reqProgTot = reqs.filter(r => r.status === "진행").length;
    const vocDoneTot = vocOnlyAll.filter(v => v.status === "완료" || v.status === "요구 반영").length;
    const vocProgTot = vocOnlyAll.filter(v => v.status === "진행").length;
    const defDoneTot = allDefects.filter(d => d.status === "완료").length;
    const defOpenTot = allDefects.length - defDoneTot;

    const pmSrc = pmRep || integ || {};
    return {
      projName, startDate, endDate, refDate, wn, wkShort, wkLabel,
      weekStart: wkStart, weekEnd: wkEnd, nextStart: nxtStart, nextEnd: nxtEnd,
      overallSummary: pmSrc.currentWeekSummary ? String(pmSrc.currentWeekSummary).trim() : "",
      overallNext: pmSrc.nextWeekSummary ? String(pmSrc.nextWeekSummary).trim() : "",
      overallIssues: pmSrc.issuesNotes ? String(pmSrc.issuesNotes).trim() : "",
      subRows, domainRows, totalPlan, totalAct, totalRate, totalPhase,
      reqTot, reqDoneTot, reqProgTot,
      vocTot: vocOnlyAll.length, vocDoneTot, vocProgTot,
      defTot: allDefects.length, defDoneTot, defOpenTot,
      // 외부 의존 · 선행 현안 (PPT · 보기와 같은 자료 — 종합 보고서에서 고른 줄)
      depReport: (integ && integ.snapshot && Array.isArray(integ.snapshot.depReport)) ? integ.snapshot.depReport : DepStatus.reportData(integ || { scope: "ALL" }),
      riskReport: (integ && integ.snapshot && integ.snapshot.riskReport) ? integ.snapshot.riskReport : RiskIssue.reportData(integ || { scope: "ALL" })
    };
  },

  generate(opts = {}) {
    const tone = opts.tone || this._tone || "casual";
    const incIssues = opts.includeIssues !== false;
    const incNext = opts.includeNext !== false;
    const incReq = opts.includeReq !== false;
    const incVoc = opts.includeVoc !== false;
    const incPatch = opts.includePatch !== false;
    const incMtg = opts.includeMtg !== false;
    const c = this._collect(opts.weekNum);
    const isCasual = tone === "casual";

    const subject = `[주간보고] ${c.projName} ${c.wkShort} 진행 현황 공유 (실적 ${c.totalAct}% / 달성률 ${c.totalRate}%)`;
    const L = [];

    if (isCasual) {
      L.push("안녕하세요.");
      L.push(`${c.projName} ${c.wkShort} 주간 진행 현황 공유드립니다.`);
      L.push("");
    }

    // [정형 ①] 프로젝트명 / 기간 / 보고 주차 / PM 총괄 요약
    L.push(`■ 프로젝트명 : ${c.projName}`);
    L.push(`■ 사업 기간  : ${c.startDate} ~ ${c.endDate}`);
    L.push(`■ 보고 주차  : ${c.wkLabel} (기준일: ${c.refDate})`);
    if (c.overallSummary) L.push(`■ PM 총괄 요약 : ${c.overallSummary.split(/\r?\n/)[0]}`);
    if (incIssues && c.overallIssues && c.overallIssues !== "특이사항 없음") {
      L.push(`■ 핵심 현안  : ${c.overallIssues.split(/\r?\n/)[0]}`);
    }
    L.push("");

    // [정형 ②] 통합 → 분야별 → 서브시스템별 진척률 & 현재 진행단계
    L.push("1. 공정 진척 현황 (계획 / 실적 / 달성률)");
    L.push(`■ 통합 진척률 : 계획 ${c.totalPlan}% / 실적 ${c.totalAct}% / 달성률 ${c.totalRate}% - ${c.totalPhase}`);
    const bl = Baseline.summary(wbsData, projectConfig);   // 기준선 대비 (확정 기준선의 일정 · 가중치)
    if (bl.has && bl.plan !== null) L.push(`■ 기준선 대비 : 계획 ${bl.plan}% / 실적 ${bl.actual}% / SPI ${bl.spi === null ? "-" : bl.spi.toFixed(2)} (기준선 ${bl.no}, 종료 예정 ${bl.endVar > 0 ? "+" : ""}${bl.endVar}일)`);
    c.domainRows.forEach(d => {
      L.push(`■ ${d.domain} 분야 진척률 : 계획 ${d.pProg}% / 실적 ${d.aProg}% / 달성률 ${d.rate}% - ${d.curPhase}`);
      d.subs.forEach(s => {
        L.push(`    - ${s.code} : 계획 ${s.pProg}% / 실적 ${s.aProg}% / 달성률 ${s.rate}% - ${s.curPhase}`);
      });
    });

    // 공정 진척 다음: 리스크 · 이슈 — 등록한 것 + 자동 도출 요약 한 줄 (현안을 넣을 때만)
    if (incIssues && c.riskReport) {
      const items = c.riskReport.items || [];
      L.push(`■ 리스크 · 이슈 (등록 ${items.length}건)`);
      items.slice(0, 10).forEach(r => L.push(`    - [${r.kind}] ${r.id} ${r.title}${r.system ? ` (${r.system})` : ""}${r.impact ? ` · 영향 ${r.impact}` : ""}${r.owner ? ` · ${r.owner}` : ""}${r.due ? ` · ~${r.due}` : ""}${r.action ? ` → ${r.action}` : ""}`));
      if (items.length > 10) L.push(`    - 외 ${items.length - 10}건은 첨부 보고서 참조`);
      L.push(`    - 자동 도출: ${(c.riskReport.auto || []).map(a => `${a.label} ${a.n}`).join(" · ") || "없음"}`);
    }

    // 공정 진척 다음: 외부 의존 · 선행 현안 (현안을 넣을 때만)
    if (incIssues && c.depReport.length) {
      L.push(`■ 외부 의존 · 선행 현안 (${c.depReport.length}건)`);
      c.depReport.slice(0, 10).forEach(r => {
        const when = [r.date, r.left].filter(Boolean).join(" ");
        L.push(`    - [${r.warn}] ${DepStatus.kindKo(r.kind)} ${r.id} ${r.title}${r.party ? ` (${r.party})` : ""}${when ? ` · ${when}` : ""}${r.action ? ` → ${r.action}` : ""}`);
      });
      if (c.depReport.length > 10) L.push(`    - 외 ${c.depReport.length - 10}건은 첨부 보고서 참조`);
    }

    // [정형 ③] 요구사항 · VOC · 테스트 결함 현황
    if (incReq || incVoc) {
      L.push("");
      L.push("2. 요구사항 · VOC · 테스트 결함 현황");
      const reqRate = c.reqTot ? Math.round(((c.reqDoneTot + c.reqProgTot) / c.reqTot) * 100) : 0;
      const vocRate = c.vocTot ? Math.round((c.vocDoneTot / c.vocTot) * 100) : 100;
      if (incReq) {
        L.push(`■ 요구사항 진행 현황 : 전체 ${c.reqTot}건 (완료 ${c.reqDoneTot}건 / 진행 ${c.reqProgTot}건 / 대기·보류 ${Math.max(0, c.reqTot - c.reqDoneTot - c.reqProgTot)}건, 착수·완료율 ${reqRate}%)`);
        c.subRows.forEach(s => {
          L.push(`    - ${s.code} : 전체 ${s.reqs.length}건 (완료 ${s.reqDone} / 진행 ${s.reqProg} / 대기·보류 ${s.reqWait})`);
        });
      }
      if (incVoc) {
        L.push(`■ VOC 처리 현황 : 전체 ${c.vocTot}건 (완료·반영 ${c.vocDoneTot}건 / 진행 ${c.vocProgTot}건 / 대기·보류 ${Math.max(0, c.vocTot - c.vocDoneTot - c.vocProgTot)}건, 처리율 ${vocRate}%)`);
        L.push(`■ 테스트 결함 현황 : 전체 ${c.defTot}건 (조치 완료 ${c.defDoneTot}건 / 미결 ${c.defOpenTot}건)`);
        c.subRows.forEach(s => {
          L.push(`    - ${s.code} : VOC ${s.vocs.length}건 (완료·반영 ${s.vocDone} / 미결 ${s.vocOpen.length}) · 결함 ${s.defs.length}건 (완료 ${s.defDone} / 미결 ${s.defOpen.length})`);
        });
      }
    }

    // [정형 ④] 금주 패치 실적 및 이후 패치 계획
    if (incPatch && typeof SimplePatch !== "undefined") {
      const pWk = SimplePatch.forWeek(c.weekStart, c.weekEnd, c.subRows.map(s => s.code));
      if (pWk.current.length || pWk.planned.length) {
        L.push("");
        L.push("3. 패치 진행 현황 및 향후 계획");
        L.push(`■ 금주 진행 패치 (${pWk.current.length}건)`);
        if (pWk.current.length) {
          pWk.current.forEach(p => {
            L.push(`    - [${p.date || "-"}] (${p.system || "-"}) ${p.content || "-"} | 대상: ${SimplePatch.formatTargets(p.targets)} | 상태: ${p.status || "진행전"}`);
          });
        } else {
          L.push("    - 해당 없음");
        }
        L.push(`■ 이후 패치 계획 (${pWk.planned.length}건)`);
        if (pWk.planned.length) {
          pWk.planned.forEach(p => {
            L.push(`    - [${p.date || "-"}] (${p.system || "-"}) ${p.content || "-"} | 대상: ${SimplePatch.formatTargets(p.targets)} | 상태: ${p.status || "예정"}`);
          });
        } else {
          L.push("    - 예정된 패치 없음");
        }
      }
    }

    // [서술형 ⑤] 서브시스템별 금주 실적 / 차주 계획 2줄 분리 설명체 보고 (WBS · VOC · 결함 · 회의 · 패치)
    L.push("");
    L.push("4. 서브시스템별 주요 추진 내용 (WBS · VOC · 결함 · 회의 · 패치)");
    c.subRows.forEach(s => {
      const pmTxt = s.pm ? ` (${s.pm})` : "";
      L.push(`■ ${s.code}${pmTxt}`);

      // ── [금주 실적] 문단 ──
      const curSents = [];
      if (s.curSummary && s.curTasks.length) {
        curSents.push(isCasual
          ? `${s.curSummary} 중심으로 진행했으며, 주요 WBS 과업으로 ${s.curTasks.slice(0, 3).join(", ")} 등을 수행했습니다.`
          : `${s.curSummary} 중심으로 추진하였으며, 주요 WBS 과업(${s.curTasks.slice(0, 3).join(", ")})을 수행함.`);
      } else if (s.curSummary) {
        curSents.push(isCasual ? `${s.curSummary} 중심으로 진행했습니다.` : `${s.curSummary} 중심으로 추진함.`);
      } else if (s.curTasks.length) {
        curSents.push(isCasual ? `WBS 과업은 ${s.curTasks.slice(0, 3).join(", ")} 중심으로 진행했습니다.` : `WBS 과업은 ${s.curTasks.slice(0, 3).join(", ")} 중심으로 추진함.`);
      } else {
        curSents.push(isCasual ? `현재 '${s.curPhase}' 단계를 계획 일정에 맞춰 정상 진행했습니다.` : `현재 '${s.curPhase}' 단계를 계획 일정에 따라 정상 추진함.`);
      }

      if (incIssues && (s.delayed.length || (s.issuesNotes && s.issuesNotes !== "특이사항 없음"))) {
        const delTxt = (s.issuesNotes && s.issuesNotes !== "특이사항 없음")
          ? s.issuesNotes
          : s.delayed.slice(0, 2).map(t => `'${t.name}'(${Math.round(parseFloat(t.aProg) || 0)}%)`).join(", ");
        curSents.push(isCasual ? `지연·현안 사항으로 ${delTxt} 건이 있어 만회 조치를 병행하고 있습니다.` : `지연·현안 사항인 ${delTxt} 건에 대해 만회 조치를 병행 중임.`);
      }

      if (incVoc && s.vocs.length) {
        if (s.vocOpen.length) {
          const vTop = s.vocOpen.slice(0, 2).map(v => `'${v.title}'(${v.action || v.status})`).join(", ");
          curSents.push(isCasual ? `VOC는 전체 ${s.vocs.length}건 중 미결 ${s.vocOpen.length}건(${vTop})을 중심으로 처리 중입니다.` : `VOC는 전체 ${s.vocs.length}건 중 미결 ${s.vocOpen.length}건(${vTop})을 조치 중임.`);
        } else {
          curSents.push(isCasual ? `접수된 VOC ${s.vocs.length}건은 모두 처리 완료했습니다.` : `접수 VOC ${s.vocs.length}건 전량 처리 완료함.`);
        }
      }

      if (incVoc && s.defs.length) {
        if (s.defOpen.length) {
          const dTop = s.defOpen.slice(0, 2).map(d => `'${d.title}'(${d.judge || d.severity || "결함"}, ${d.action || d.status || "수정 중"})`).join(", ");
          curSents.push(isCasual ? `테스트 결함은 총 ${s.defs.length}건 중 ${s.defDone}건을 조치 완료했으며, 미결 ${s.defOpen.length}건(${dTop})을 수정·검증 중입니다.` : `테스트 결함 총 ${s.defs.length}건 중 ${s.defDone}건 조치 완료, 미결 ${s.defOpen.length}건(${dTop}) 수정·검증 중임.`);
        } else {
          curSents.push(isCasual ? `테스트 결함 ${s.defs.length}건은 모두 조치 및 검증을 완료했습니다.` : `테스트 결함 ${s.defs.length}건 전량 조치 완료함.`);
        }
      }

      if (incMtg && s.mtgsCur.length) {
        const mCurTxt = s.mtgsCur.slice(0, 2).map(m => `'${m.title}'(${String(m.date || "").slice(5)}${m.summary ? `, ${m.summary}` : ""})`).join(", ");
        curSents.push(isCasual ? `회의는 ${mCurTxt}를 진행해 주요 협의 사항을 정리했습니다.` : `회의는 ${mCurTxt} 실시하여 주요 사항을 협의함.`);
      }

      if (incPatch && s.patchesCur.length) {
        const pcTxt = s.patchesCur.slice(0, 2).map(p => `[${String(p.date || "").slice(5)}] ${p.content}(${p.status || "진행"})`).join(", ");
        curSents.push(isCasual ? `패치는 ${pcTxt} 건을 반영했습니다.` : `패치는 ${pcTxt} 건 반영함.`);
      }

      L.push("  - 금주 실적 : " + curSents.join(" "));

      // ── [차주 계획] 문단 (다음 줄 분리) ──
      if (incNext) {
        const nxtSents = [];
        if (s.nextSummary && s.nextTasks.length) {
          nxtSents.push(isCasual
            ? `${s.nextSummary} 중심으로 ${s.nextTasks.slice(0, 3).join(", ")} 과업을 추진할 예정입니다.`
            : `${s.nextSummary} 중심으로 ${s.nextTasks.slice(0, 3).join(", ")} 과업 추진 예정임.`);
        } else if (s.nextSummary) {
          nxtSents.push(isCasual ? `${s.nextSummary} 중심으로 추진할 예정입니다.` : `${s.nextSummary} 추진 예정임.`);
        } else if (s.nextTasks.length) {
          nxtSents.push(isCasual ? `${s.nextTasks.slice(0, 3).join(", ")} 과업을 집중 진행할 예정입니다.` : `${s.nextTasks.slice(0, 3).join(", ")} 집중 추진 예정임.`);
        }

        if (incMtg && s.mtgsNext.length) {
          const mNxtTxt = s.mtgsNext.slice(0, 2).map(m => `'${m.title}'(${String(m.date || "").slice(5)})`).join(", ");
          nxtSents.push(isCasual ? `회의는 ${mNxtTxt} 일정이 예정되어 있습니다.` : `회의는 ${mNxtTxt} 예정임.`);
        }

        if (incPatch && s.patchesPlan.length) {
          const ppTxt = s.patchesPlan.slice(0, 2).map(p => `[${String(p.date || "").slice(5)}] ${p.content}`).join(", ");
          nxtSents.push(isCasual ? `패치는 ${ppTxt} 배포를 진행할 예정입니다.` : `패치는 ${ppTxt} 배포 예정임.`);
        }

        if (nxtSents.length) {
          L.push("  - 차주 계획 : " + nxtSents.join(" "));
        }
      }
    });

    if (isCasual) {
      L.push("");
      L.push("상세 일정 및 그래프는 첨부된 주간보고서(파워포인트 · HTML)를 참고해 주시기 바랍니다.");
      L.push("감사합니다.");
    } else {
      L.push("");
      L.push("※ 상세 공정표 및 로드맵은 첨부 주간보고서(파워포인트 · HTML) 참조. 끝.");
    }

    return { subject, body: L.join("\n"), data: c };
  },

  // 「AI 문장 다듬기 프롬프트 복사」 — 사용자가 복사해 직접 쓰는 AI 에 붙여 넣음 (프로그램이 외부로 보내지 않음)
  POLISH_RULES: [
    "1. 상단 정형 영역(프로젝트 정보, PM 총괄 요약, 1. 공정 진척 현황, 2. 요구사항·VOC·테스트 결함 현황, 3. 패치 진행 현황 및 향후 계획)의 수치·날짜·ID·형식은 절대 변경하지 말고 그대로 유지해 주세요.",
    "2. '4. 서브시스템별 주요 추진 내용' 문단만 {tone}로 자연스럽고 매끄럽게 다듬어 주세요.",
    "3. 각 서브시스템은 반드시 `- 금주 실적 :` 줄과 다음 줄의 `- 차주 계획 :` 줄로 분리된 형식을 유지해 주세요.",
    "4. 문단에 포함된 5가지 항목 — ① WBS Task(금주·차주) ② VOC 현황 ③ 테스트 결함 ④ 회의(실적·계획) ⑤ 패치(실적·계획) — 중 어떤 내용이나 수치도 누락하거나 임의로 바꾸지 마세요."
  ],
  POLISH_TONES: { formal: "간결한 개조식 보고체(~함, ~추진 예정임)", casual: "정중하고 자연스러운 비즈니스 메일체(~했습니다, ~예정입니다)" },
  buildAiPrompt() {
    const val = id => (document.getElementById(id) || {}).value || "";
    const tone = this.POLISH_TONES[this._tone === "formal" ? "formal" : "casual"];
    return ["아래 프로젝트 주간보고 메일 초안을 다듬어 주세요."].concat(this.POLISH_RULES.map(r => r.replace("{tone}", tone)), ["", `[제목] ${val("mrSubject")}`, "[본문 초안]", val("mrBody")]).join("\n");
  },


  open(weekNum) {
    if (typeof ReportTabs !== "undefined" && typeof ReportTabs.open === "function") {
      if (weekNum && typeof ReportTabs.syncWeek === "function") ReportTabs.syncWeek(weekNum);
      ReportTabs.open("mail");
      return;
    }
    this._weekNum = weekNum || null;
    this.refresh();
  },
  close() {
    if (typeof ReportTabs !== "undefined" && typeof ReportTabs.show === "function") ReportTabs.show("weekly");
  },
  setTone(tone) {
    this._tone = tone === "formal" ? "formal" : "casual";
    document.querySelectorAll("[data-mr-tone]").forEach(b => {
      b.classList.toggle("active", b.getAttribute("data-mr-tone") === this._tone);
    });
    this.refresh();
  },
  refresh(weekNum) {
    if (weekNum) this._weekNum = parseInt(weekNum, 10);
    else {
      const sel = document.getElementById("rpMailWeek");
      if (sel && sel.value) this._weekNum = parseInt(sel.value, 10);
      else if (typeof WeeklyReportManager !== "undefined" && WeeklyReportManager.listWeek) this._weekNum = parseInt(WeeklyReportManager.listWeek, 10);
    }
    const incIssues = (document.getElementById("mrIncIssues") || { checked: true }).checked;
    const incNext = (document.getElementById("mrIncNext") || { checked: true }).checked;
    const incReq = (document.getElementById("mrIncReq") || { checked: true }).checked;
    const incVoc = (document.getElementById("mrIncVoc") || { checked: true }).checked;
    const incPatch = (document.getElementById("mrIncPatch") || { checked: true }).checked;
    const incMtg = (document.getElementById("mrIncMtg") || { checked: true }).checked;
    const res = this.generate({
      weekNum: this._weekNum, tone: this._tone,
      includeIssues: incIssues, includeNext: incNext, includeReq: incReq,
      includeVoc: incVoc, includePatch: incPatch, includeMtg: incMtg
    });
    const sEl = document.getElementById("mrSubject");
    const bEl = document.getElementById("mrBody");
    if (sEl) sEl.value = res.subject;
    if (bEl) bEl.value = res.body;
    document.querySelectorAll("[data-mr-tone]").forEach(b => {
      b.classList.toggle("active", b.getAttribute("data-mr-tone") === this._tone);
    });
  },
  async _copyText(txt, okMsg) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(txt);
      } else {
        const ta = document.createElement("textarea");
        ta.value = txt;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        ta.remove();
      }
      if (typeof showToast === "function") showToast(okMsg);
    } catch (e) {
      if (typeof showToast === "function") showToast("⚠️ 클립보드 복사 실패 — 텍스트를 직접 선택해 복사해 주세요.");
    }
  },
  copySubject() { return this._copyText((document.getElementById("mrSubject") || {}).value || "", "📋 메일 제목을 복사했습니다."); },
  copyBody() { return this._copyText((document.getElementById("mrBody") || {}).value || "", "📋 메일 본문을 복사했습니다. 사내 메일에 바로 붙여넣으세요."); },
  copyAll() {
    const s = (document.getElementById("mrSubject") || {}).value || "";
    const b = (document.getElementById("mrBody") || {}).value || "";
    return this._copyText(`제목: ${s}\n\n${b}`, "📋 메일 제목과 본문을 함께 복사했습니다.");
  },
  copyAiPrompt() { return this._copyText(this.buildAiPrompt(), "✨ AI 문장 다듬기용 프롬프트를 복사했습니다."); },
};
window.MailReport = MailReport;

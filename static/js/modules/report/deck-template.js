// =============================================================================
// 종합보고서 PPTX 양식 관리 (DeckTemplate) — 커스텀 PPTX 양식에 {{키}}를 채워 내려받음
// -----------------------------------------------------------------------------
//  - 회의록 엑셀 양식(MeetingTemplate)과 동일한 UI·저장 구조(projectConfig.reportTemplates.deck)
//  - 올린 양식이 있으면 PptxTemplate.fill()로 채워 다운로드, 없으면 기본 Executive A4 엔진(ExecDeck) 사용
//  - 기본 Executive A4 PPTX 양식({{키}} 사전 배치)을 바로 내려받아 로고·색상만 수정 후 재업로드 가능
// =============================================================================
var DeckTemplate = {
  MAX_BYTES: 3 * 1024 * 1024, // 3MB 권장 제한 (글꼴 포함 저장 해제 시 통상 100KB~1MB)
  KEYS: [
    ["프로젝트명 · 주차 · 기준일 · 작성자", "표지 및 헤더 기본 정보"],
    ["계획진척 · 실적진척 · 달성률 · 공정차이", "종합 WBS 공정 핵심 KPI (예: 49%, 45%, 91.8%, -4%p)"],
    ["전체작업수 · 완료작업수 · 지연건수", "최하위(Leaf) WBS Task 집계 및 기준일 지연 건수"],
    ["요구사항전체 · 요구사항완료 · 요구사항완료율", "요구사항(REQ) 전체·완료·완료율"],
    ["VOC전체 · VOC미결 · VOC처리율", "VOC 접수·미결·처리율"],
    ["결함전체 · 결함미결 · 결함심각미결 · 결함조치율", "테스트 결함 전체·미결·결함(심각) 미결·조치율"],
    ["액션미결 · 액션지연", "회의 Action Item 미결 및 기준일 지연 건수"],
    ["금주실적요약 · 차주계획요약 · 이슈현안", "선택 주차 종합 주간보고 텍스트 요약"],
    ["서브시스템.이름 · 도메인 · 계획 · 실적 · 달성률 · 지연", "반복 표 행(<a:tr>) — 서브시스템별 WBS 공정 현황"],
    ["지연.서브시스템 · ID · 작업명 · 담당자 · 종료일 · 실적", "반복 표 행(<a:tr>) — 기준일 지연 Task 목록 (최대 12행)"],
    ["결함.ID · 서브시스템 · 제목 · 판정 · 상태 · 목표일", "반복 표 행(<a:tr>) — 미결 테스트 결함 목록 (최대 12행)"]
  ],

  _store() {
    if (typeof projectConfig === "undefined" || !projectConfig) return null;
    projectConfig.reportTemplates = projectConfig.reportTemplates || {};
    return projectConfig.reportTemplates;
  },

  custom() {
    const st = this._store();
    return (st && st.deck && st.deck.base64) ? st.deck : null;
  },

  hasUploaded() { const c = this.custom(); return !!(c && c.base64); },
  hasCustom() {
    const isCustomDesign = typeof ExecDeck !== "undefined" && ExecDeck.options && ExecDeck.options().design === "custom";
    return isCustomDesign && this.hasUploaded();
  },

  _b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  },

  _bytesToB64(bytes) {
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  },

  // 선택 주차 기준 치환 값 생성
  values(weekNum) {
    const c = (typeof ExecDeck !== "undefined" && ExecDeck.collect) ? ExecDeck.collect(weekNum) : null;
    const refDate = (c && c.data && c.data.reportDate) || (typeof projectConfig !== "undefined" && projectConfig.reportDate) || new Date().toISOString().slice(0, 10);
    const m = (c && c.m) || {};
    const pVal = parseFloat(m.totalPlan) || 0;
    const aVal = parseFloat(m.totalActual) || 0;
    const gap = Math.round((aVal - pVal) * 10) / 10;

    const reqs = (typeof reqMasterData !== "undefined" && Array.isArray(reqMasterData) ? reqMasterData : []).filter(r => r && r.status !== "삭제");
    const reqDone = reqs.filter(r => r.status === "완료").length;
    const vocs = (typeof vocData !== "undefined" && Array.isArray(vocData) ? vocData : []).filter(v => v && v.status !== "삭제" && v.category !== "버그");
    const vocDone = vocs.filter(v => v.status === "완료" || v.status === "요구 반영").length;
    const defs = (typeof defectData !== "undefined" && Array.isArray(defectData) ? defectData : []).filter(d => {
      if (!d) return false;
      const st = typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(d) : (d.defectStatus || d.status);
      return st !== "삭제";
    });
    const defDone = defs.filter(d => (typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(d) : (d.defectStatus || d.status)) === "완료").length;
    const defSev = defs.filter(d => {
      const st = typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(d) : (d.defectStatus || d.status);
      const j = typeof Metrics !== "undefined" && Metrics.defectJudgeOf ? Metrics.defectJudgeOf(d) : (d.defectJudge || "미판정");
      return st !== "완료" && j === "결함(심각)";
    }).length;
    const acts = (typeof SimpleEnhancements !== "undefined" && SimpleEnhancements.collectAllActions ? SimpleEnhancements.collectAllActions() : []);
    const actOpen = acts.filter(a => !a.done).length;
    const actDel = acts.filter(a => !a.done && a.due && a.due < refDate).length;

    const wbsAll = (typeof wbsData !== "undefined" && Array.isArray(wbsData) ? wbsData : []);
    const leaves = wbsAll.filter(t => t && t.isLeaf !== false);
    const isDelayed = t => {
      if (typeof SimpleDashboardV2 !== "undefined" && SimpleDashboardV2._isWbsDelayed) return SimpleDashboardV2._isWbsDelayed(t, refDate);
      return t.status === "지연" || (t.pEnd && t.pEnd < refDate && (parseFloat(t.aProg) || 0) < 100);
    };
    const delayed = leaves.filter(isDelayed);
    const sysList = (typeof getAllSubsystemNames === "function" ? getAllSubsystemNames() : []);

    const subRows = sysList.map(sys => {
      const root = wbsAll.find(t => t && t.system === sys && t.level === 1);
      const sp = root ? (parseFloat(root.pProg) || 0) : 0;
      const sa = root ? (parseFloat(root.aProg) || 0) : 0;
      const sRate = typeof Metrics !== "undefined" && Metrics.achv ? Metrics.achv(sp, sa, 1) : 100;
      const sDel = leaves.filter(t => t.system === sys && isDelayed(t)).length;
      return {
        이름: sys,
        도메인: (typeof WBSEngine !== "undefined" && WBSEngine.getSubsystemDomain) ? WBSEngine.getSubsystemDomain(sys) : "-",
        계획: `${sp.toFixed(1)}%`,
        실적: `${sa.toFixed(1)}%`,
        달성률: `${sRate}%`,
        지연: `${sDel}건`
      };
    });

    const delayRows = delayed.map(t => ({
      서브시스템: t.system || "-",
      ID: t.id || "-",
      작업명: t.name || "-",
      담당자: t.owner || "-",
      종료일: t.pEnd || "-",
      실적: `${Math.round(parseFloat(t.aProg) || 0)}%`
    }));

    const defRows = defs
      .filter(d => (typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(d) : d.defectStatus) !== "완료")
      .map(d => ({
        ID: d.id || "-",
        서브시스템: d.system || "-",
        제목: d.title || "-",
        판정: typeof Metrics !== "undefined" && Metrics.defectJudgeOf ? Metrics.defectJudgeOf(d) : (d.defectJudge || "미판정"),
        상태: typeof SimpleDefects !== "undefined" ? SimpleDefects._getDefectStatus(d) : (d.defectStatus || "대기"),
        목표일: d.dueDate || d.targetDate || "-"
      }));

    const pct = (a, b) => b > 0 ? Math.round((a / b) * 100) : 0;
    const integ = (c && c.integ) || {};
    return {
      프로젝트명: (c && c.projName) || (typeof projectConfig !== "undefined" && projectConfig.projectName) || "프로젝트",
      주차: (c && c.wObj && c.wObj.fullLabel) || refDate,
      기준일: refDate,
      작성자: (c && c.author) || (typeof AuthManager !== "undefined" && AuthManager.getCurrentUser()?.name) || "PM",
      계획진척: `${pVal.toFixed(1)}%`,
      실적진척: `${aVal.toFixed(1)}%`,
      달성률: `${m.achieveRate || (pVal > 0 ? Math.round((aVal / pVal) * 1000) / 10 : 100)}%`,
      공정차이: `${gap >= 0 ? "+" : ""}${gap.toFixed(1)}%p`,
      전체작업수: `${leaves.length}건`,
      완료작업수: `${leaves.filter(t => (parseFloat(t.aProg) || 0) >= 100).length}건`,
      지연건수: `${delayed.length}건`,
      요구사항전체: `${reqs.length}건`,
      요구사항완료: `${reqDone}건`,
      요구사항완료율: `${pct(reqDone, reqs.length)}%`,
      VOC전체: `${vocs.length}건`,
      VOC미결: `${vocs.length - vocDone}건`,
      VOC처리율: `${pct(vocDone, vocs.length)}%`,
      결함전체: `${defs.length}건`,
      결함미결: `${defs.length - defDone}건`,
      결함심각미결: `${defSev}건`,
      결함조치율: `${pct(defDone, defs.length)}%`,
      액션미결: `${actOpen}건`,
      액션지연: `${actDel}건`,
      금주실적요약: integ.currentWeekSummary || "금주 주요 실적 요약 없음",
      차주계획요약: integ.nextWeekSummary || "차주 주요 계획 요약 없음",
      이슈현안: integ.issuesNotes || "특이 현안 없음",
      서브시스템: subRows,
      지연: delayRows,
      결함: defRows
    };
  },

  // {{키}}가 배치된 기본 Executive A4 PPTX 템플릿 생성 (사용자가 내려받아 로고/디자인만 수정해 재업로드 가능)
  buildDefaultTemplateBlob() {
    const E = PptxTemplate.xmlEsc;
    const EMU = v => Math.round(v * 914400);
    const W = EMU(10.833), H = EMU(7.5); // Executive A4 가로 비율

    const shape = (id, name, x, y, w, h, fill, text, sizePt, opts = {}) => `
      <p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${E(name)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="${EMU(x)}" y="${EMU(y)}"/><a:ext cx="${EMU(w)}" cy="${EMU(h)}"/></a:xfrm>
        <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
        ${fill ? `<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>` : "<a:noFill/>"}
        ${opts.line ? `<a:ln w="12700"><a:solidFill><a:srgbClr val="${opts.line}"/></a:solidFill></a:ln>` : "<a:ln><a:noFill/></a:ln>"}
      </p:spPr>
      <p:txBody><a:bodyPr wrap="square" anchor="${opts.anchor || "t"}" lIns="72000" rIns="72000" tIns="45000" bIns="45000"/><a:lstStyle/>
        <a:p><a:pPr algn="${opts.align || "l"}"/><a:r><a:rPr lang="ko-KR" sz="${Math.round((sizePt || 12) * 100)}" b="${opts.bold ? 1 : 0}" dirty="0"><a:solidFill><a:srgbClr val="${opts.color || "1F2937"}"/></a:solidFill><a:latin typeface="Malgun Gothic"/><a:ea typeface="Malgun Gothic"/></a:rPr><a:t xml:space="preserve">${E(text || "")}</a:t></a:r></a:p>
      </p:txBody></p:sp>`;

    const nativeTable = (id, x, y, w, h, cols, templateRow) => {
      const colXml = cols.map(c => `<a:gridCol w="${EMU(c.w)}"/>`).join("");
      const hdrCells = cols.map(c => `<a:tc><a:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="ko-KR" sz="1000" b="1" dirty="0"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ea typeface="Malgun Gothic"/></a:rPr><a:t>${E(c.h)}</a:t></a:r></a:p></a:txBody><a:tcPr anchor="ctr"><a:solidFill><a:srgbClr val="191D24"/></a:solidFill></a:tcPr></a:tc>`).join("");
      const rowCells = templateRow.map((cell, i) => `<a:tc><a:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p><a:pPr algn="${cols[i].align || "ctr"}"/><a:r><a:rPr lang="ko-KR" sz="950" b="0" dirty="0"><a:solidFill><a:srgbClr val="1F2937"/></a:solidFill><a:ea typeface="Malgun Gothic"/></a:rPr><a:t xml:space="preserve">${E(cell)}</a:t></a:r></a:p></a:txBody><a:tcPr anchor="ctr"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:tcPr></a:tc>`).join("");
      return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id}" name="Table ${id}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>
        <p:xfrm><a:off x="${EMU(x)}" y="${EMU(y)}"/><a:ext cx="${EMU(w)}" cy="${EMU(h)}"/></p:xfrm>
        <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl>
          <a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>${colXml}</a:tblGrid>
          <a:tr h="${EMU(0.38)}">${hdrCells}</a:tr>
          <a:tr h="${EMU(0.36)}">${rowCells}</a:tr>
        </a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
    };

    const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"`;
    const X = s => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${s}`;
    const emptyGrpSpPr = `<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>`;
    const wrapSlide = body => X(`<p:sld ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>${emptyGrpSpPr}${body}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`);

    const headBar = title =>
      shape(2, "HdrBarR", 0.36, 0.16, 0.05, 0.20, "EA002C", "", 1) +
      shape(3, "HdrBarO", 0.36, 0.36, 0.05, 0.18, "F47725", "", 1) +
      shape(4, "HdrBg", 0.48, 0.12, 9.9, 0.48, "", title, 16, { bold: true, color: "111827", anchor: "ctr" }) +
      shape(5, "RedLine", 0, 0.68, 7.36, 0.032, "EA002C", "", 1) +
      shape(6, "OrgLine", 7.36, 0.68, 3.473, 0.032, "F47725", "", 1) +
      shape(7, "FootR", 0, 7.18, 7.36, 0.018, "EA002C", "", 1) +
      shape(8, "FootO", 7.36, 7.18, 3.473, 0.018, "F47725", "", 1) +
      shape(9, "Foot", 0.36, 7.20, 10.11, 0.28, "", "{{프로젝트명}}  ·  기준일: {{기준일}}", 7.5, { color: "6B7280", align: "r", anchor: "ctr" });

    // Slide 1: 표지 (심플 화이트 테마 · 프로젝트명 · 주차 · 기준일자)
    const s1 = wrapSlide(
      shape(2, "TopRed", 0, 0, 7.36, 0.06, "EA002C", "", 1) +
      shape(3, "TopOrg", 7.36, 0, 3.473, 0.06, "F47725", "", 1) +
      shape(4, "RightStrip", 10.28, 0.06, 0.553, 7.44, "F3F4F6", "", 1) +
      shape(5, "RightRed", 10.24, 0.06, 0.04, 4.8, "EA002C", "", 1) +
      shape(6, "RightOrg", 10.24, 4.86, 0.04, 2.64, "F47725", "", 1) +
      shape(7, "CoverEye", 0.85, 1.72, 6.0, 0.30, "", "WEEKLY PROJECT REPORT", 8.5, { bold: true, color: "6B7280" }) +
      shape(8, "CoverTitle", 0.85, 2.08, 8.6, 0.80, "", "{{프로젝트명}}", 24, { bold: true, color: "111827" }) +
      shape(9, "CoverSub", 0.85, 2.90, 8.6, 0.65, "", "주간 종합보고서", 24, { bold: true, color: "111827" }) +
      shape(10, "SubLineR", 0.85, 3.66, 0.80, 0.045, "EA002C", "", 1) +
      shape(11, "SubLineO", 1.65, 3.66, 0.40, 0.045, "F47725", "", 1) +
      shape(12, "CoverWeek", 0.85, 4.18, 4.60, 0.48, "F3F4F6", "{{주차}}", 10, { bold: true, color: "111827", align: "ctr", anchor: "ctr", line: "D1D5DB" }) +
      shape(13, "CoverDiv", 0.85, 5.25, 8.40, 0.012, "E5E7EB", "", 1) +
      shape(14, "CoverDate", 0.85, 5.45, 5.0, 0.36, "", "작성일자 (기준일자)    {{기준일}}", 10, { bold: true, color: "374151" })
    );

    // Slide 2: 종합 진척 현황 + 서브시스템별 공정표
    const s2 = wrapSlide(
      headBar("1. 종합 진척 현황 및 서브시스템별 공정") +
      shape(10, "K1", 0.4, 0.95, 2.4, 0.85, "F8F9FB", "계획 진척: {{계획진척}}", 13, { bold: true, align: "ctr", anchor: "ctr", line: "D4D4D8" }) +
      shape(11, "K2", 2.95, 0.95, 2.4, 0.85, "F8F9FB", "실적 진척: {{실적진척}}", 13, { bold: true, color: "EA002C", align: "ctr", anchor: "ctr", line: "D4D4D8" }) +
      shape(12, "K3", 5.5, 0.95, 2.4, 0.85, "F8F9FB", "달성률: {{달성률}} ({{공정차이}})", 12, { bold: true, align: "ctr", anchor: "ctr", line: "D4D4D8" }) +
      shape(13, "K4", 8.05, 0.95, 2.38, 0.85, "FEF2F2", "지연 Task: {{지연건수}}", 13, { bold: true, color: "B91C1C", align: "ctr", anchor: "ctr", line: "FECACA" }) +
      nativeTable(20, 0.4, 2.05, 10.03, 3.6, [
        { h: "도메인", w: 1.8 }, { h: "서브시스템", w: 2.2 }, { h: "계획", w: 1.5 }, { h: "실적", w: 1.5 }, { h: "달성률", w: 1.5 }, { h: "지연", w: 1.53 }
      ], ["{{서브시스템.도메인}}", "{{서브시스템.이름}}", "{{서브시스템.계획}}", "{{서브시스템.실적}}", "{{서브시스템.달성률}}", "{{서브시스템.지연}}"])
    );

    // Slide 3: 지연 Task 및 결함/이슈 현황
    const s3 = wrapSlide(
      headBar("2. 기준일 지연 Task 및 품질·이슈 요약") +
      shape(10, "Sum1", 0.4, 0.95, 10.03, 0.45, "F8F9FB", "요구사항 {{요구사항완료}}/{{요구사항전체}} ({{요구사항완료율}})  ·  VOC 미결 {{VOC미결}}  ·  결함 미결 {{결함미결}} (심각 {{결함심각미결}})  ·  미결 Action {{액션미결}} (지연 {{액션지연}})", 10.5, { bold: true, anchor: "ctr", line: "D4D4D8" }) +
      nativeTable(21, 0.4, 1.55, 10.03, 2.4, [
        { h: "파트", w: 1.1 }, { h: "WBS ID", w: 1.1 }, { h: "지연 Task 명", w: 4.53, align: "l" }, { h: "담당자", w: 1.1 }, { h: "종료일", w: 1.2 }, { h: "실적", w: 1.0 }
      ], ["{{지연.서브시스템}}", "{{지연.ID}}", "{{지연.작업명}}", "{{지연.담당자}}", "{{지연.종료일}}", "{{지연.실적}}"]) +
      nativeTable(22, 0.4, 4.2, 10.03, 2.4, [
        { h: "결함 ID", w: 1.2 }, { h: "파트", w: 1.1 }, { h: "미결 결함 제목", w: 4.13, align: "l" }, { h: "판정", w: 1.3 }, { h: "상태", w: 1.1 }, { h: "목표일", w: 1.2 }
      ], ["{{결함.ID}}", "{{결함.서브시스템}}", "{{결함.제목}}", "{{결함.판정}}", "{{결함.상태}}", "{{결함.목표일}}"])
    );

    // Slide 4: 주간 실적 · 차주 계획 · 현안
    const s4 = wrapSlide(
      headBar("3. 금주 주요 실적 · 차주 계획 및 핵심 현안") +
      shape(10, "B1H", 0.4, 0.95, 4.9, 0.36, "191D24", "금주 주요 실적", 11.5, { bold: true, color: "FFFFFF", anchor: "ctr" }) +
      shape(11, "B1T", 0.4, 1.31, 4.9, 3.2, "FFFFFF", "{{금주실적요약}}", 10.5, { line: "D4D4D8" }) +
      shape(12, "B2H", 5.53, 0.95, 4.9, 0.36, "EA002C", "차주 중점 계획", 11.5, { bold: true, color: "FFFFFF", anchor: "ctr" }) +
      shape(13, "B2T", 5.53, 1.31, 4.9, 3.2, "FFFFFF", "{{차주계획요약}}", 10.5, { line: "D4D4D8" }) +
      shape(14, "B3H", 0.4, 4.7, 10.03, 0.36, "F47725", "핵심 이슈 및 협조 요청 사항", 11.5, { bold: true, color: "FFFFFF", anchor: "ctr" }) +
      shape(15, "B3T", 0.4, 5.06, 10.03, 1.85, "FFFBEB", "{{이슈현안}}", 10.5, { line: "FDE68A" })
    );

    const slidesXml = [s1, s2, s3, s4];
    const n = slidesXml.length;
    const font = "Malgun Gothic";
    const slideRels = X(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/></Relationships>`);
    const theme = X(`<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="IOSTAR Report"><a:themeElements>
<a:clrScheme name="IOSTAR"><a:dk1><a:srgbClr val="111827"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="191D24"/></a:dk2><a:lt2><a:srgbClr val="F8FAFC"/></a:lt2>
<a:accent1><a:srgbClr val="EA002C"/></a:accent1><a:accent2><a:srgbClr val="F47725"/></a:accent2><a:accent3><a:srgbClr val="334155"/></a:accent3><a:accent4><a:srgbClr val="15803D"/></a:accent4><a:accent5><a:srgbClr val="B45309"/></a:accent5><a:accent6><a:srgbClr val="B91C1C"/></a:accent6>
<a:hlink><a:srgbClr val="2563EB"/></a:hlink><a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink></a:clrScheme>
<a:fontScheme name="IOSTAR"><a:majorFont><a:latin typeface="${font}"/><a:ea typeface="${font}"/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="${font}"/><a:ea typeface="${font}"/><a:cs typeface=""/></a:minorFont></a:fontScheme>
<a:fmtScheme name="IOSTAR"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst>
<a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst>
<a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst>
<a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
</a:themeElements><a:objectDefaults/><a:extraClrSchemeLst/></a:theme>`);
    const lvl = `<a:lvl1pPr><a:defRPr sz="1800"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mn-lt"/><a:ea typeface="+mn-ea"/></a:defRPr></a:lvl1pPr>`;
    const master = X(`<p:sldMaster ${NS}><p:cSld><p:bg><p:bgRef idx="1001"><a:schemeClr val="bg1"/></p:bgRef></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>${emptyGrpSpPr}</p:spTree></p:cSld>
<p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
<p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle>${lvl}</p:titleStyle><p:bodyStyle>${lvl}</p:bodyStyle><p:otherStyle>${lvl}</p:otherStyle></p:txStyles></p:sldMaster>`);
    const layout = X(`<p:sldLayout ${NS} type="blank" preserve="1"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>${emptyGrpSpPr}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`);
    const sldIds = slidesXml.map((_, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join("");
    const presRels = [`<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>`]
      .concat(slidesXml.map((_, i) => `<Relationship Id="rId${i + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${i + 1}.xml"/>`))
      .concat([
        `<Relationship Id="rId${n + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>`,
        `<Relationship Id="rId${n + 3}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/presProps" Target="presProps.xml"/>`,
        `<Relationship Id="rId${n + 4}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/viewProps" Target="viewProps.xml"/>`,
        `<Relationship Id="rId${n + 5}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/tableStyles" Target="tableStyles.xml"/>`
      ]).join("");
    const ct = `<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>` +
      `<Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>` +
      `<Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>` +
      `<Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>` +
      `<Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/>` +
      `<Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/>` +
      `<Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/>` +
      slidesXml.map((_, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("");

    const files = [
      { name: "[Content_Types].xml", data: X(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${ct}</Types>`) },
      { name: "_rels/.rels", data: X(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/></Relationships>`) },
      { name: "ppt/presentation.xml", data: X(`<p:presentation ${NS} saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${sldIds}</p:sldIdLst><p:sldSz cx="${W}" cy="${H}"/><p:notesSz cx="${H}" cy="${W}"/><p:defaultTextStyle>${lvl}</p:defaultTextStyle></p:presentation>`) },
      { name: "ppt/_rels/presentation.xml.rels", data: X(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${presRels}</Relationships>`) },
      { name: "ppt/theme/theme1.xml", data: theme },
      { name: "ppt/slideMasters/slideMaster1.xml", data: master },
      { name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", data: X(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/></Relationships>`) },
      { name: "ppt/slideLayouts/slideLayout1.xml", data: layout },
      { name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", data: X(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/></Relationships>`) },
      { name: "ppt/presProps.xml", data: X(`<p:presentationPr ${NS}/>`) },
      { name: "ppt/viewProps.xml", data: X(`<p:viewPr ${NS}><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>`) },
      { name: "ppt/tableStyles.xml", data: X(`<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>`) }
    ];
    slidesXml.forEach((xml, i) => {
      files.push({ name: `ppt/slides/slide${i + 1}.xml`, data: xml });
      files.push({ name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: slideRels });
    });
    return PptxTemplate.zip(files);
  },

  downloadSampleTemplate() {
    let blob = null;
    let slideNote = "";
    // Executive Red 전체 장표(S-커브 그래프 · 통합 로드맵 · 불릿 차트 · 매트릭스 · 서브시스템별 주간보고)를 기본 커스텀 양식으로 생성
    if (typeof ExecDeck !== "undefined" && typeof ExecDeck.build === "function" && typeof ExecDeck.toPptxBlob === "function") {
      try {
        const wn = (typeof ReportTabs !== "undefined" && ReportTabs.deckWeek) ? ReportTabs.deckWeek() : ExecDeck.week();
        const deck = ExecDeck.build(wn);
        if (deck && deck.slides && deck.slides.length) {
          blob = ExecDeck.toPptxBlob(deck);
          slideNote = ` (Executive Red 전체 ${deck.slides.length}장 포함)`;
        }
      } catch (e) { console.warn("Executive Red 기본 양식 생성 폴백:", e); }
    }
    if (!blob) blob = this.buildDefaultTemplateBlob();
    if (typeof ExcelSync !== "undefined" && typeof ExcelSync._triggerDownload === "function") {
      ExcelSync._triggerDownload(blob, "IOSTAR_주간보고서_커스텀_기본양식.pptx");
    }
    if (typeof showToast === "function") showToast(`📥 커스텀 기본 양식(IOSTAR_주간보고서_커스텀_기본양식.pptx)${slideNote}을 내려받았습니다. 디자인·로고를 수정하거나 {{키}}를 배치해 커스텀 양식으로 올려보세요.`);
  },

  async upload(event) {
    const inp = event && event.target ? event.target : document.getElementById("deckTemplateUploadInput");
    const file = inp && inp.files && inp.files[0];
    if (inp) inp.value = "";
    if (!file) return;
    if (!/\.pptx$/i.test(file.name)) return showToast("⚠️ .pptx 파일만 올릴 수 있습니다.", "warning");
    if (file.size > this.MAX_BYTES) return showToast(`⚠️ 파일 크기(${(file.size / 1024 / 1024).toFixed(2)}MB)가 권장 한도(3MB)를 초과합니다. 파워포인트에서 '글꼴 포함 저장'을 해제해 용량을 줄여주세요.`, "warning");
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const keys = await PptxTemplate.inspectKeys(buf);
      const st = this._store();
      if (!st) return;
      st.deck = {
        name: file.name,
        base64: this._bytesToB64(buf),
        size: file.size,
        keyCount: keys.length,
        keys: keys.slice(0, 40),
        uploadedAt: new Date().toISOString().slice(0, 16).replace("T", " ")
      };
      if (typeof ExecDeck !== "undefined" && ExecDeck.saveOptions) ExecDeck.saveOptions({ design: "custom" });
      if (typeof persistChanges === "function") persistChanges();
      this.renderSettings();
      if (typeof ReportTabs !== "undefined" && ReportTabs.cur === "deck") ReportTabs.renderDeck();
      showToast(`✅ 커스텀 PPTX 양식 [${file.name}]을 등록했습니다 (감지된 치환 키 ${keys.length}개). [💾 저장]을 눌러 기록하세요.`);
    } catch (err) {
      showToast("⚠️ 커스텀 PPTX 양식 읽기 오류: " + (err && err.message || err), "error");
    }
  },

  reset() {
    const st = this._store();
    if (st && st.deck) delete st.deck;
    if (typeof persistChanges === "function") persistChanges();
    this.renderSettings();
    if (typeof ReportTabs !== "undefined" && ReportTabs.cur === "deck") ReportTabs.renderDeck();
    showToast("↩️ 커스텀 PPTX 양식을 삭제했습니다.");
  },

  async fillAndDownload(weekNum) {
    const cur = this.custom();
    if (!cur) return ExecDeck.downloadPptx(weekNum);
    try {
      const bytes = this._b64ToBytes(cur.base64);
      const vals = this.values(weekNum);
      const res = await PptxTemplate.fill(bytes, vals);
      const c = ExecDeck.collect(weekNum);
      const fname = `${(c && c.docNo) || "종합보고서"}_커스텀양식.pptx`;
      if (typeof ExcelSync !== "undefined" && typeof ExcelSync._triggerDownload === "function") {
        ExcelSync._triggerDownload(res.blob, fname);
      }
      showToast(`📥 커스텀 양식 PPTX(${fname}, ${res.slideCount}장)를 내려받았습니다.`);
    } catch (err) {
      showToast("⚠️ 커스텀 PPTX 양식 채우기 오류: " + (err && err.message || err), "error");
    }
  },

  previewMapping(weekNum) {
    const vals = this.values(weekNum);
    const cur = this.custom();
    const esc = s => typeof escapeHtml === "function" ? escapeHtml(String(s == null ? "" : s)) : String(s == null ? "" : s);
    const scalarRows = Object.keys(vals).filter(k => !Array.isArray(vals[k]))
      .map(k => `<tr><td><code>{{${esc(k)}}}</code></td><td>${esc(vals[k])}</td></tr>`).join("");
    const listInfo = Object.keys(vals).filter(k => Array.isArray(vals[k]))
      .map(k => `<li><b>{{${esc(k)}.*}}</b> : ${vals[k].length}행 (슬라이드당 최대 ${PptxTemplate.MAX_TABLE_ROWS}행 반복)</li>`).join("");
    const w = window.open("", "_blank");
    if (!w) return showToast("⚠️ 팝업이 차단되었습니다. 브라우저 팝업을 허용해 주세요.", "warning");
    w.document.open();
    w.document.write(`<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><title>PPTX 양식 치환 미리보기</title>
      <style>body{font-family:'Malgun Gothic',sans-serif;padding:20px;color:#1e293b;background:#f8fafc;}h2{margin:0 0 8px;}table{width:100%;border-collapse:collapse;background:#fff;margin-top:12px;}th,td{border:1px solid #e2e8f0;padding:7px 10px;text-align:left;font-size:13px;}th{background:#191d24;color:#fff;}code{background:#f1f5f9;padding:2px 5px;border-radius:4px;color:#b91c1c;}</style></head>
      <body><h2>📽 커스텀 PPTX 양식 치환 데이터 미리보기</h2>
      <div>적용 양식: <b>${esc(cur ? cur.name : "기본 양식")}</b></div>
      <ul>${listInfo}</ul>
      <table><thead><tr><th style="width:240px;">치환 키</th><th>실제 채워질 값</th></tr></thead><tbody>${scalarRows}</tbody></table></body></html>`);
    w.document.close();
  },

  renderSettings() {
    const box = document.getElementById("deckTemplateBox");
    if (!box) return;
    const cur = this.custom();
    const esc = s => typeof escapeHtml === "function" ? escapeHtml(String(s == null ? "" : s)) : String(s == null ? "" : s);
    box.innerHTML = `
      <div class="u-flex u-jc-between u-ai-center u-wrap u-gap-8 u-mb-8">
        <div class="u-fs-sm">
          ${cur
            ? `✅ <b>커스텀 양식 적용 중:</b> <code>${esc(cur.name)}</code> (${(cur.size / 1024).toFixed(1)} KB · 키 ${cur.keyCount || 0}개 · ${esc(cur.uploadedAt || "")})`
            : `ℹ️ <b>커스텀 양식 미등록</b> — 커스텀 PPTX 양식을 올리면 <code>{{키}}</code> 위치에 자료를 자동 채워 내려받습니다.`}
        </div>
        <div class="u-flex u-gap-6 u-wrap">
          <input type="file" id="deckTemplateUploadInput" accept=".pptx" style="display:none;" data-change="DeckTemplate.upload" data-change-args='["$event"]'>
          <button type="button" class="btn btn-sm" data-btn="excel-down" data-click="DeckTemplate.downloadSampleTemplate">📥 커스텀 기본 양식 (파워포인트) 다운로드</button>
          <button type="button" class="btn btn-sm btn-primary" data-click="UiH.clickEl" data-click-args='["deckTemplateUploadInput"]'>📤 커스텀 PPTX 양식 올리기</button>
          ${cur ? `<button type="button" class="btn btn-sm" data-btn="cancel" data-click="DeckTemplate.reset">🗑️ 커스텀 양식 삭제</button>` : ""}
        </div>
      </div>
      <div class="lk-hint u-mb-8">커스텀 PPTX 양식에 아래 <code>{{이름}}</code>을 적어 올리세요 (3MB 이하 권장 · 파워포인트 저장 시 '글꼴 포함' 해제 권장). 표 행에 <code>{{목록.필드}}</code>를 넣으면 항목 수만큼 자동 복제됩니다.</div>
      <details>
        <summary class="u-pointer u-fs-xs u-bold u-c-primary">📋 지원하는 PPTX 치환 키 목록 보기 (${this.KEYS.length}종)</summary>
        <div class="table-container u-mt-6">
          <table class="matrix-table">
            <thead><tr><th style="width:45%;">치환 키 ({{키}})</th><th>설명</th></tr></thead>
            <tbody>${this.KEYS.map(([k, d]) => `<tr><td class="u-tl"><code>{{${esc(k)}}}</code></td><td class="u-tl">${esc(d)}</td></tr>`).join("")}</tbody>
          </table>
        </div>
      </details>
    `;
  }
};
window.DeckTemplate = DeckTemplate;

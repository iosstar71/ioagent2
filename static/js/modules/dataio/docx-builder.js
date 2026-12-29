// ===================================================================
// 순수 자바스크립트 OpenXML DOCX 빌더 (DocxBuilder)
// 회의록 워드 파일. 주간보고 워드는 modules/weekly/weekly-export.js (WeeklyExport)
// ===================================================================
const DocxBuilder = {
  // <w:t> 안에 넣는 글: 여러 줄로 쓴 글은 줄바꿈 그대로 (앞의 빈칸도)
  _text(s) { return ExcelSync.escapeXml(s).replace(/\r?\n/g, '</w:t><w:br/><w:t xml:space="preserve">'); },
  // 회의 정보 표 (일시 · 장소 · 참석자)
  _minutesInfo(m, bodyParts, st) {
    const { headerBg, tableBorder, subHeaderBg, colorPrimary, esc, fullTitle, scheduleStr, colorSecondary } = st;
    // 1. 회의 기본 정보 (엑셀 회의록 순서: 제목 → 회의일정 → 회의장소 → 참석자 [+ 주관/상태/요약])
    const attList = m.attendees || [];
    const attText = attList.length
      ? attList.map(a => [a.dept, a.name, a.role].filter(Boolean).join(" ") + (a.attendance && a.attendance !== "참석" ? ` (${a.attendance})` : "")).join(", ")
      : "-";

    bodyParts.push(`
      <w:tbl>
        <w:tblPr>
          <w:tblW w:w="9400" w:type="dxa"/>
          <w:tblBorders>
            <w:top w:val="single" w:sz="12" w:space="0" w:color="${headerBg}"/>
            <w:left w:val="single" w:sz="4" w:space="0" w:color="${tableBorder}"/>
            <w:bottom w:val="single" w:sz="12" w:space="0" w:color="${headerBg}"/>
            <w:right w:val="single" w:sz="4" w:space="0" w:color="${tableBorder}"/>
            <w:insideH w:val="single" w:sz="4" w:space="0" w:color="${tableBorder}"/>
            <w:insideV w:val="single" w:sz="4" w:space="0" w:color="${tableBorder}"/>
          </w:tblBorders>
        </w:tblPr>
        <w:tblGrid>
          <w:gridCol w:w="1700"/>
          <w:gridCol w:w="3000"/>
          <w:gridCol w:w="1700"/>
          <w:gridCol w:w="3000"/>
        </w:tblGrid>
        <w:tr>
          <w:tc><w:tcPr><w:tcW w:w="1700" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${subHeaderBg}"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${colorPrimary}"/></w:rPr><w:t>제목</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="7700" w:type="dxa"/><w:gridSpan w:val="3"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${colorPrimary}"/></w:rPr><w:t>${esc(fullTitle)}</w:t></w:r></w:p></w:tc>
        </w:tr>
        <w:tr>
          <w:tc><w:tcPr><w:tcW w:w="1700" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${subHeaderBg}"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${colorPrimary}"/></w:rPr><w:t>회의일정</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:t>${esc(scheduleStr)}</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="1700" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${subHeaderBg}"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${colorPrimary}"/></w:rPr><w:t>회의장소</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:t>${esc(m.location || "-")}</w:t></w:r></w:p></w:tc>
        </w:tr>
        <w:tr>
          <w:tc><w:tcPr><w:tcW w:w="1700" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${subHeaderBg}"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${colorPrimary}"/></w:rPr><w:t>주관</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:t>${esc(Who.name(m.host) || "-")}</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="1700" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${subHeaderBg}"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${colorPrimary}"/></w:rPr><w:t>진행 상태</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="3000" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${colorSecondary}"/></w:rPr><w:t>${esc(m.status || "-")}</w:t></w:r></w:p></w:tc>
        </w:tr>
        <w:tr>
          <w:tc><w:tcPr><w:tcW w:w="1700" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${subHeaderBg}"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${colorPrimary}"/></w:rPr><w:t>참석자</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="7700" w:type="dxa"/><w:gridSpan w:val="3"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:t>${esc(attText)}</w:t></w:r></w:p></w:tc>
        </w:tr>
      </w:tbl>
    `);
  },

  // 안건 · 결정 사항
  _minutesAgendas(m, bodyParts, st) {
    const { szH1, colorPrimary, szH2, esc, thinBorders, subHeaderBg, colorSecondary } = st;
    // 2. 회의 내용 (엑셀 회의록 순서/명칭: 회의 내용 → 안건 N. 제목 / 논의 / ▶ 결정)
    const agdList = (m.agendas || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    bodyParts.push(`
      <w:p>
        <w:pPr><w:pStyle w:val="Heading1"/><w:spacing w:before="220" w:after="100"/></w:pPr>
        <w:r><w:rPr><w:b/><w:sz w:val="${szH1}"/><w:color w:val="${colorPrimary}"/></w:rPr><w:t>1. 회의 내용</w:t></w:r>
      </w:p>
    `);
    if (agdList.length === 0) {
      bodyParts.push(`<w:p><w:pPr><w:ind w:left="200"/><w:spacing w:after="80"/></w:pPr><w:r><w:rPr><w:color w:val="64748B"/></w:rPr><w:t>(등록된 회의 안건 없음)</w:t></w:r></w:p>`);
    } else {
      agdList.forEach((a, i) => {
        bodyParts.push(`
          <w:p>
            <w:pPr><w:pStyle w:val="Heading2"/><w:spacing w:before="120" w:after="60"/></w:pPr>
            <w:r><w:rPr><w:b/><w:sz w:val="${szH2}"/><w:color w:val="${colorPrimary}"/></w:rPr><w:t>안건 ${i + 1}. ${esc(a.title || "-")}</w:t></w:r>
          </w:p>
          <w:tbl>
            <w:tblPr>
              <w:tblW w:w="9400" w:type="dxa"/>
              <w:tblBorders>${thinBorders}</w:tblBorders>
            </w:tblPr>
            <w:tblGrid>
              <w:gridCol w:w="1800"/>
              <w:gridCol w:w="7600"/>
            </w:tblGrid>
            <w:tr>
              <w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${subHeaderBg}"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${colorSecondary}"/></w:rPr><w:t>논의 내용</w:t></w:r></w:p></w:tc>
              <w:tc><w:tcPr><w:tcW w:w="7600" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:t>${esc(a.discussion || "-")}</w:t></w:r></w:p></w:tc>
            </w:tr>
            <w:tr>
              <w:tc><w:tcPr><w:tcW w:w="1800" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${subHeaderBg}"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${colorPrimary}"/></w:rPr><w:t>▶ 결정 사항</w:t></w:r></w:p></w:tc>
              <w:tc><w:tcPr><w:tcW w:w="7600" w:type="dxa"/></w:tcPr><w:p><w:pPr><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/></w:rPr><w:t>${esc(a.decision || "-")}</w:t></w:r></w:p></w:tc>
            </w:tr>
          </w:tbl>
        `);
      });
    }
  },

  // Action Item 표
  _minutesActions(m, bodyParts, st) {
    const { szH1, colorPrimary, headerBg, headerTextColor, thickBottom, esc, colorSecondary, tableBorder } = st;
    // 3. Action item (엑셀 회의록 컬럼 순서/명칭: NO | 내용 | 담당자 | 완료예정일 | 비고 + 마지막 행 굵은 하단 선)
    const actList = (m.actionItems || []).filter(a => !Metrics.isDel(a));
    bodyParts.push(`
      <w:p>
        <w:pPr><w:pStyle w:val="Heading1"/><w:spacing w:before="240" w:after="100"/></w:pPr>
        <w:r><w:rPr><w:b/><w:sz w:val="${szH1}"/><w:color w:val="${colorPrimary}"/></w:rPr><w:t>2. Action item</w:t></w:r>
      </w:p>
    `);
    if (actList.length === 0) {
      bodyParts.push(`<w:p><w:pPr><w:ind w:left="200"/><w:spacing w:after="80"/></w:pPr><w:r><w:rPr><w:color w:val="64748B"/></w:rPr><w:t>(도출된 Action item 없음)</w:t></w:r></w:p>`);
    } else {
      let actTrs = `
        <w:tr>
          <w:tc><w:tcPr><w:tcW w:w="700" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${headerBg}"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${headerTextColor}"/></w:rPr><w:t>NO</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="4500" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${headerBg}"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${headerTextColor}"/></w:rPr><w:t>내용</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="1400" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${headerBg}"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${headerTextColor}"/></w:rPr><w:t>담당자</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="1500" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${headerBg}"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${headerTextColor}"/></w:rPr><w:t>완료예정일</w:t></w:r></w:p></w:tc>
          <w:tc><w:tcPr><w:tcW w:w="1300" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${headerBg}"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="60" w:after="60"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${headerTextColor}"/></w:rPr><w:t>비고</w:t></w:r></w:p></w:tc>
        </w:tr>
      `;
      actList.forEach((act, idx) => {
        const isLast = idx === actList.length - 1;
        const bdr = isLast ? thickBottom : "";
        const contentStr = [act.title, act.content].filter(Boolean).join(" — ") || "-";
        const noteStr = [act.status && !Metrics.isReady(act) ? act.status : "", Who.name(act.requester) ? `요청: ${Who.name(act.requester)}` : ""].filter(Boolean).join(" / ") || "-";
        actTrs += `
          <w:tr>
            <w:tc><w:tcPr><w:tcW w:w="700" w:type="dxa"/>${bdr}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="45" w:after="45"/></w:pPr><w:r><w:t>${idx + 1}</w:t></w:r></w:p></w:tc>
            <w:tc><w:tcPr><w:tcW w:w="4500" w:type="dxa"/>${bdr}</w:tcPr><w:p><w:pPr><w:spacing w:before="45" w:after="45"/></w:pPr><w:r><w:t>${esc(contentStr)}</w:t></w:r></w:p></w:tc>
            <w:tc><w:tcPr><w:tcW w:w="1400" w:type="dxa"/>${bdr}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="45" w:after="45"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${colorSecondary}"/></w:rPr><w:t>${esc(Who.name(act.owner) || "-")}</w:t></w:r></w:p></w:tc>
            <w:tc><w:tcPr><w:tcW w:w="1500" w:type="dxa"/>${bdr}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="45" w:after="45"/></w:pPr><w:r><w:rPr><w:b/><w:color w:val="${colorPrimary}"/></w:rPr><w:t>${esc(act.dueDate || "-")}</w:t></w:r></w:p></w:tc>
            <w:tc><w:tcPr><w:tcW w:w="1300" w:type="dxa"/>${bdr}</w:tcPr><w:p><w:pPr><w:jc w:val="center"/><w:spacing w:before="45" w:after="45"/></w:pPr><w:r><w:t>${esc(noteStr)}</w:t></w:r></w:p></w:tc>
          </w:tr>
        `;
      });
      bodyParts.push(`
        <w:tbl>
          <w:tblPr>
            <w:tblW w:w="9400" w:type="dxa"/>
            <w:tblBorders>
              <w:top w:val="single" w:sz="12" w:space="0" w:color="${headerBg}"/>
              <w:left w:val="single" w:sz="4" w:space="0" w:color="${tableBorder}"/>
              <w:bottom w:val="single" w:sz="18" w:space="0" w:color="${headerBg}"/>
              <w:right w:val="single" w:sz="4" w:space="0" w:color="${tableBorder}"/>
              <w:insideH w:val="single" w:sz="4" w:space="0" w:color="${tableBorder}"/>
              <w:insideV w:val="single" w:sz="4" w:space="0" w:color="${tableBorder}"/>
            </w:tblBorders>
          </w:tblPr>
          <w:tblGrid>
            <w:gridCol w:w="700"/>
            <w:gridCol w:w="4500"/>
            <w:gridCol w:w="1400"/>
            <w:gridCol w:w="1500"/>
            <w:gridCol w:w="1300"/>
          </w:tblGrid>
          ${actTrs}
        </w:tbl>
      `);
    }
  },

  // 문서 스타일 (글꼴 · 제목 크기)
  _minutesStyles(st) {
    const { docxFont, szBase, szH1, colorPrimary, szH2, colorSecondary } = st;
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:docDefaults>
        <w:rPrDefault>
          <w:rPr>
            <w:rFonts w:ascii="${docxFont}" w:eastAsia="${docxFont}" w:hAnsi="${docxFont}" w:cs="${docxFont}"/>
            <w:sz w:val="${szBase}"/>
            <w:color w:val="1F2937"/>
          </w:rPr>
        </w:rPrDefault>
      </w:docDefaults>
      <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
        <w:name w:val="Normal"/>
        <w:pPr><w:spacing w:after="80" w:line="260" w:lineRule="auto"/></w:pPr>
        <w:rPr>
          <w:rFonts w:ascii="${docxFont}" w:eastAsia="${docxFont}" w:hAnsi="${docxFont}" w:cs="${docxFont}"/>
          <w:sz w:val="${szBase}"/>
        </w:rPr>
      </w:style>
      <w:style w:type="table" w:default="1" w:styleId="TableNormal">
        <w:name w:val="Normal Table"/>
        <w:rPr>
          <w:rFonts w:ascii="${docxFont}" w:eastAsia="${docxFont}" w:hAnsi="${docxFont}" w:cs="${docxFont}"/>
          <w:sz w:val="${szBase}"/>
        </w:rPr>
      </w:style>
      <w:style w:type="paragraph" w:styleId="Heading1">
        <w:name w:val="heading 1"/>
        <w:pPr><w:spacing w:before="240" w:after="100"/></w:pPr>
        <w:rPr>
          <w:rFonts w:ascii="${docxFont}" w:eastAsia="${docxFont}" w:hAnsi="${docxFont}" w:cs="${docxFont}"/>
          <w:b/>
          <w:sz w:val="${szH1}"/>
          <w:color w:val="${colorPrimary}"/>
        </w:rPr>
      </w:style>
      <w:style w:type="paragraph" w:styleId="Heading2">
        <w:name w:val="heading 2"/>
        <w:pPr><w:spacing w:before="180" w:after="80"/></w:pPr>
        <w:rPr>
          <w:rFonts w:ascii="${docxFont}" w:eastAsia="${docxFont}" w:hAnsi="${docxFont}" w:cs="${docxFont}"/>
          <w:b/>
          <w:sz w:val="${szH2}"/>
          <w:color w:val="${colorSecondary}"/>
        </w:rPr>
      </w:style>
    </w:styles>`;
  },

  // 주간보고 워드는 js/weekly-export.js (WeeklyExport) 에서 만듦

  // =========================================================================
  // 회의록 독립 OpenXML DOCX 생성기
  // =========================================================================
  buildMeetingMinutesDocx(m, projName = "프로젝트") {
    const esc = s => this._text(s);
    const bodyParts = [];

    const pal = (ExcelSync.getExportThemePalette)
      ? ExcelSync.getExportThemePalette()
      : { fontSize: 10, fontName: "맑은 고딕", primary: "1E3A8A", secondary: "2563EB", accent: "0284C7" };

    const docxFont = pal.fontName || "맑은 고딕";
    const docxFontSize = pal.fontSize || 10;
    const colorPrimary = pal.primary || "1E3A8A";
    const colorSecondary = pal.secondary || colorPrimary;
    const headerBg = pal.headerBg || colorPrimary;
    const headerTextColor = pal.headerTextColor || "FFFFFF";
    const subHeaderBg = pal.subHeaderBg || "EFF6FF";
    const tableBorder = pal.border || "CBD5E1";

    const szBase = docxFontSize * 2;
    const szH1 = (docxFontSize + 4) * 2;
    const szH2 = (docxFontSize + 1) * 2;
    const szTitle = (docxFontSize + 10) * 2;

    const fullTitle = m.system ? `[${m.system}] ${m.title || ""}` : (m.title || "");
    const timeRange = [m.startTime, m.endTime].filter(Boolean).join("~");
    const scheduleStr = [m.date, timeRange].filter(Boolean).join(" ") || "-";
    const thinBorders = `<w:top w:val="single" w:sz="4" w:space="0" w:color="${tableBorder}"/><w:left w:val="single" w:sz="4" w:space="0" w:color="${tableBorder}"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="${tableBorder}"/><w:right w:val="single" w:sz="4" w:space="0" w:color="${tableBorder}"/><w:insideH w:val="single" w:sz="4" w:space="0" w:color="${tableBorder}"/><w:insideV w:val="single" w:sz="4" w:space="0" w:color="${tableBorder}"/>`;
    const thickBottom = `<w:tcBorders><w:bottom w:val="single" w:sz="18" w:space="0" w:color="${headerBg}"/></w:tcBorders>`;
    const st = { esc, docxFont, szBase, szH1, szH2, colorPrimary, colorSecondary, headerBg, headerTextColor, subHeaderBg, tableBorder, thinBorders, thickBottom, fullTitle, scheduleStr };

    // 문서 제목 (엑셀 회의록 양식 기준: 회의록)
    bodyParts.push(`
      <w:p>
        <w:pPr>
          <w:jc w:val="center"/>
          <w:spacing w:before="80" w:after="60"/>
        </w:pPr>
        <w:r>
          <w:rPr>
            <w:rFonts w:ascii="${docxFont}" w:eastAsia="${docxFont}"/>
            <w:b/>
            <w:sz w:val="${szTitle}"/>
            <w:color w:val="${colorPrimary}"/>
          </w:rPr>
          <w:t>회의록</w:t>
        </w:r>
      </w:p>
      <w:p>
        <w:pPr>
          <w:jc w:val="center"/>
          <w:spacing w:before="0" w:after="180"/>
        </w:pPr>
        <w:r>
          <w:rPr>
            <w:rFonts w:ascii="${docxFont}" w:eastAsia="${docxFont}"/>
            <w:b/>
            <w:sz w:val="22"/>
            <w:color w:val="${colorSecondary}"/>
          </w:rPr>
          <w:t>${esc(projName)}  |  ${esc(fullTitle)}</w:t>
        </w:r>
      </w:p>
    `);

    this._minutesInfo(m, bodyParts, st);

    if (m.summary) {
      bodyParts.push(`
        <w:p>
          <w:pPr>
            <w:shd w:val="clear" w:color="auto" w:fill="${subHeaderBg}"/>
            <w:pBdr><w:left w:val="single" w:sz="24" w:space="8" w:color="${headerBg}"/></w:pBdr>
            <w:ind w:left="200" w:right="200"/>
            <w:spacing w:before="120" w:after="100"/>
          </w:pPr>
          <w:r><w:rPr><w:b/><w:color w:val="${colorPrimary}"/></w:rPr><w:t xml:space="preserve">회의 요약: </w:t></w:r>
          <w:r><w:t>${esc(m.summary)}</w:t></w:r>
        </w:p>
      `);
    }

    this._minutesAgendas(m, bodyParts, st);

    this._minutesActions(m, bodyParts, st);

    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <w:body>
        ${bodyParts.join("")}
        <w:sectPr>
          <w:pgSz w:w="11906" w:h="16838"/>
          <w:pgMar w:top="1440" w:right="1253" w:bottom="1440" w:left="1253" w:header="708" w:footer="708" w:gutter="0"/>
        </w:sectPr>
      </w:body>
    </w:document>`;

    const content_types = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
      <Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
      <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
    </Types>`;

    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
    </Relationships>`;

    const doc_rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
    <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
    </Relationships>`;

    const styles = this._minutesStyles(st);

    const files = [
      { name: "[Content_Types].xml", content: content_types },
      { name: "_rels/.rels", content: rels },
      { name: "word/_rels/document.xml.rels", content: doc_rels },
      { name: "word/styles.xml", content: styles },
      { name: "word/document.xml", content: docXml }
    ];

    return ExcelSync._createZipBlob(files, "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  }

};

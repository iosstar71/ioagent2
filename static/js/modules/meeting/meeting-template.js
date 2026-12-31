// =============================================================================
// 회의록 엑셀 양식 (MeetingTemplate) — 회사 회의록 양식(xlsx)에 회의 내용을 채워 내려받음
// -----------------------------------------------------------------------------
//  양식: 프로젝트 설정의 올린 양식(projectConfig.reportTemplates.meeting — [💾 저장]하면 기록, 보낼 파일 · 
//        Workgroup 서버로 팀에 함께 감) → 없으면 기본 양식(BUILTIN_REPORT_TEMPLATES.meeting, 회사 회의록 양식 기준)
//  채우기 규칙은 XlsxTemplate (자리표시 {{이름}} · 반복 {{안건.제목}} …). 자리표시 목록은 KEYS
//  안건은 최소 MIN_AGENDAS 개, Action Item 은 최소 MIN_ACTIONS 줄 자리를 남김 (손으로 적을 칸)
// =============================================================================
var MeetingTemplate = {
  MIN_AGENDAS: 5,
  MIN_ACTIONS: 4,
  MAX_AGENDA_ROW_LINES: 20,   // 안건 1행 최대 추정 줄 수 (Excel 단일 행 높이 한도 409.5pt 방지)
  MAX_BYTES: 1024 * 1024,
  KEYS: [
    ["제목", "[서브시스템] 회의명 (서브시스템이 없으면 회의명)"], ["회의명", "회의명"], ["서브시스템", "서브시스템"], ["프로젝트명", "프로젝트명"],
    ["일정", "일자 시작~종료 (예: 2027-05-28 10:00~11:30)"], ["일자", "회의 일자"], ["시작", "시작 시각"], ["종료", "종료 시각"],
    ["장소", "회의 장소"], ["주관", "주관 · 발표"], ["상태", "회의 상태"], ["요약", "회의 목적 · 총괄 요약"],
    ["참석자목록", "참석자 한 줄에 한 명: 부서 이름 역할 (불참 · 대리 등은 괄호)"], ["참석자수", "참석자 수"], ["작성일", "내려받은 날"],
    ["안건.내용", "반복 — 안건별 B:H 가로 병합 행 (기본 양식 B8:H8, B9:H9…, 제목 볼드 · 긴 안건은 자동으로 다음 B:H 행에 이어 출력, 최소 5행 자리)"],
    ["안건.번호 · 안건.제목 · 안건.논의 · 안건.결정", "반복 (사용자 올린 양식용 — 안건마다 이웃한 여러 줄을 한 묶음으로 복사, 최소 5개 자리)"],
    ["회의내용", "모든 안건(제목 · 논의 · 결정)을 줄바꿈으로 합친 전체 내용 (단일 칸 사용자 양식용)"],
    ["액션.번호 · 액션.내용 · 액션.담당자 · 액션.완료예정일 · 액션.상태 · 액션.비고", "반복 (Action Item 마다, 최소 4줄 자리) — 완료예정일은 엑셀 날짜 값(칸의 날짜 서식으로 보임)"]
  ],

  // 줄 1개의 예상 표시 줄 수 (B~H 9pt 병합 폭 ~90자 기준, 한글·전각 1.65칸)
  _estLineCount(line, effW = 90) {
    if (!line || !line.length) return 1;
    let w = 0;
    for (const ch of line) w += /[\u1100-\u11FF\u2010-\u27BF\u3000-\u30FF\u3130-\u318F\uAC00-\uD7AF\u4E00-\u9FFF\uFF00-\uFFEF]/.test(ch) ? 1.65 : 1;
    return Math.max(1, Math.ceil(w / effW));
  },

  // 단일 줄이 MAX_AGENDA_ROW_LINES를 넘을 정도로 길면 폭 기준으로 안전 분할
  _splitHugeLine(line, maxLines, effW = 90) {
    if (this._estLineCount(line, effW) <= maxLines) return [line];
    const maxW = Math.max(effW, maxLines * effW - 4);
    const out = [];
    let cur = "", w = 0;
    for (const ch of line) {
      const cw = /[\u1100-\u11FF\u2010-\u27BF\u3000-\u30FF\u3130-\u318F\uAC00-\uD7AF\u4E00-\u9FFF\uFF00-\uFFEF]/.test(ch) ? 1.65 : 1;
      if (w + cw > maxW && cur) { out.push(cur); cur = "    " + ch; w = 4 + cw; }
      else { cur += ch; w += cw; }
    }
    if (cur) out.push(cur);
    return out;
  },

  // 회의 → 자리표시 값
  values(m) {
    const projName = ProjectData.currentName();
    const dash = (a, b) => [a, b].filter(Boolean).join("~");
    const att = (m.attendees || []).map(a => [a.dept, a.name, a.role].filter(Boolean).join(" ") + (a.attendance && a.attendance !== "참석" ? ` (${a.attendance})` : ""));
    const sortedAgendas = (m.agendas || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    const validAgendas = sortedAgendas
      .filter(a => (a.title || "").trim() || (a.discussion || "").trim() || (a.decision || "").trim());
    const agendaRuns = [];
    const agendas = [];
    const maxLines = this.MAX_AGENDA_ROW_LINES;
    const mergedAgendas = validAgendas
      .map((a, i) => {
        const no = i + 1;
        const title = (a.title || "").trim();
        const disc = (a.discussion || "").trim();
        const dec = (a.decision || "").trim();
        const headLine = title ? `${no}. ${title}` : `${no}. 안건 ${no}`;
        const bodyLines = [];
        if (disc) {
          String(disc).replace(/\r\n?/g, "\n").split("\n").forEach(raw => {
            const l = raw.trim();
            if (!l) return;
            bodyLines.push(/^[-•·*▶▸※]/.test(l) ? `  ${l}` : `  - ${l}`);
          });
        }
        if (dec) {
          String(dec).replace(/\r\n?/g, "\n").split("\n").map(s => s.trim()).filter(Boolean)
            .forEach((l, idx) => bodyLines.push(idx === 0 ? `  ▶ 결정: ${l}` : `    ${l}`));
        }
        if (i > 0) agendaRuns.push({ text: "\n\n", bold: false });
        agendaRuns.push({ text: headLine, bold: true });
        if (bodyLines.length) agendaRuns.push({ text: "\n" + bodyLines.join("\n"), bold: false });

        // 안건별 B:H 반복 행 구성 (단일 안건이 MAX_AGENDA_ROW_LINES를 넘으면 다음 B:H 행으로 안전 분할)
        const safeBody = [];
        bodyLines.forEach(l => this._splitHugeLine(l, Math.max(4, maxLines - 2)).forEach(p => safeBody.push(p)));
        const chunks = [];
        let curChunk = [];
        let curUsed = this._estLineCount(headLine);
        safeBody.forEach(l => {
          const lc = this._estLineCount(l);
          if (curChunk.length && curUsed + lc > maxLines) {
            chunks.push(curChunk);
            curChunk = [l];
            curUsed = lc;
          } else {
            curChunk.push(l);
            curUsed += lc;
          }
        });
        chunks.push(curChunk);

        const richTitle = title ? { __xlsxRich: true, text: title, runs: [{ text: title, bold: true }] } : "";
        chunks.forEach((chunk, ci) => {
          const bodyStr = chunk.join("\n");
          if (ci === 0) {
            const txt = bodyStr ? `${headLine}\n${bodyStr}` : headLine;
            const runs = bodyStr
              ? [{ text: headLine, bold: true }, { text: "\n" + bodyStr, bold: false }]
              : [{ text: headLine, bold: true }];
            agendas.push({
              번호: no, 제목: richTitle, 논의: chunks.length === 1 ? disc : bodyStr, 결정: chunks.length === 1 ? dec : "",
              내용: { __xlsxRich: true, text: txt, runs }
            });
          } else {
            agendas.push({
              번호: "", 제목: "", 논의: bodyStr, 결정: ci === chunks.length - 1 ? dec : "",
              내용: bodyStr
            });
          }
        });
        return bodyLines.length ? `${headLine}\n${bodyLines.join("\n")}` : headLine;
      }).join("\n\n");
    const summaryText = (m.summary || "").trim();
    if (!agendas.length && summaryText) {
      const sLines = [];
      summaryText.replace(/\r\n?/g, "\n").split("\n").forEach(l => this._splitHugeLine(l, maxLines).forEach(p => sLines.push(p)));
      let cur = [], used = 0;
      const flush = () => {
        if (!cur.length) return;
        const txt = cur.join("\n");
        agendas.push({ 번호: "", 제목: "", 논의: txt, 결정: "", 내용: txt });
        cur = []; used = 0;
      };
      sLines.forEach(l => {
        const lc = this._estLineCount(l);
        if (cur.length && used + lc > maxLines) flush();
        cur.push(l); used += lc;
      });
      flush();
    }
    const agendaText = mergedAgendas || summaryText;
    const agendaRich = agendaRuns.length ? { __xlsxRich: true, text: agendaText, runs: agendaRuns } : agendaText;
    for (let i = agendas.length; i < this.MIN_AGENDAS; i++) agendas.push({ 번호: "", 제목: "", 논의: "", 결정: "", 내용: "" });   // 빈 자리는 번호도 비움 ("안건 N." 칸이 빈칸)
    const acts = (m.actionItems || []).filter(a => !Metrics.isDel(a))
      .map((a, i) => ({ 번호: i + 1, 내용: [a.title, a.content].filter(Boolean).join(" — "), 담당자: Who.name(a.owner) || "", 완료예정일: this.excelDate(a.dueDate), 상태: a.status || "", 비고: a.status && !Metrics.isReady(a) ? a.status : "" }));
    for (let i = acts.length; i < this.MIN_ACTIONS; i++) acts.push({ 번호: i + 1, 내용: "", 담당자: "", 완료예정일: "", 상태: "", 비고: "" });
    return {
      제목: m.system ? `[${m.system}] ${m.title || ""}` : (m.title || ""), 회의명: m.title || "", 서브시스템: m.system || "", 프로젝트명: projName,
      일정: [m.date, dash(m.startTime, m.endTime)].filter(Boolean).join(" "), 일자: m.date || "", 시작: m.startTime || "", 종료: m.endTime || "",
      장소: m.location || "", 주관: Who.name(m.host) || "", 상태: m.status || "", 요약: m.summary || "",
      참석자목록: att.join("\n"), 참석자수: att.length, 작성일: DayUtil.today(),
      회의내용: agendaRich, 안건목록: agendaRich,
      안건: agendas, 액션: acts
    };
  },

  // YYYY-MM-DD → 엑셀 날짜 값 (칸의 날짜 서식으로 보임). 날짜가 아니면 글 그대로
  excelDate(v) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v || ""));
    return m ? DayUtil.serial(m[0]) : (v || "");
  },

  // 지금 쓰는 양식 → { name, bytes, custom, at, by }
  current() {
    const own = ((projectConfig.reportTemplates || {}).meeting) || null;
    const src = own && own.b64 ? own : BUILTIN_REPORT_TEMPLATES.meeting;
    const bin = atob(src.b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return { name: src.name, bytes, custom: !!(own && own.b64), at: own && own.at, by: own && own.by };
  },

  // 회의록 엑셀 내려받기 (회의록 화면의 [📥 엑셀 다운로드])
  async exportExcel(meetingId) {
    if (!(await BodyLoad.meetings([meetingId]))) return;
    const m = MeetingManager._shown(meetingId);
    if (!m) return;
    const tpl = this.current();
    let r;
    let bytes = tpl.bytes;
    try { bytes = await this.withActionLine(tpl.bytes); } catch (e) { console.warn("[MeetingTemplate] action line", e); }
    try { r = await XlsxTemplate.fill(bytes, this.values(m)); }
    catch (e) { console.error("[MeetingTemplate] fill", e); return showToast(I18N.tf("⚠️ 회의록 양식을 채우지 못했습니다: {m}", { m: e.message })); }
    const filename = ExcelSync.reportName("회의록", [m.system, m.title], "xlsx", String(m.date || "").replace(/-/g, ""));
    ExcelSync._triggerDownload(r.blob, filename);
    const warn = r.unknown.length ? I18N.tf(" · 모르는 자리표시 {k} — 빈칸으로 둠", { k: r.unknown.map(k => `{{${k}}}`).join(", ") }) : "";
    showToast(I18N.tf("📄 [회의록 엑셀] {f} ({t}){w}", { f: filename, t: tpl.custom ? I18N.t("올린 양식") : I18N.t("기본 양식"), w: warn + MeetingManager.unsavedNote(meetingId) }));
  },

  // Action Item 표 아래 굵은 선 — 올린 양식에 없어도 붙임: Action 줄 다음 줄의 칸에 굵은 윗선을 줌
  // (Action 줄이 건수만큼 늘면 그 다음 줄도 함께 내려가므로 늘 마지막 줄 밑). 양식에 이미 굵은 선이 있으면 그대로
  async withActionLine(bytes) {
    const files = await XlsxTemplate.unzip(bytes), dec = new TextDecoder(), enc = new TextEncoder();
    if (!files["xl/styles.xml"]) return bytes;
    const ss = files["xl/sharedStrings.xml"] ? dec.decode(files["xl/sharedStrings.xml"]) : "";
    const strIds = (ss.match(/<si>[\s\S]*?<\/si>/g) || []).map((x, i) => x.indexOf("{{액션.") !== -1 ? i : -1).filter(i => i >= 0);
    let st = dec.decode(files["xl/styles.xml"]);
    const xfBlock = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(st), bdBlock = /<borders\b[^>]*>([\s\S]*?)<\/borders>/.exec(st);
    if (!xfBlock || !bdBlock) return bytes;
    /** @type {string[]} */
    const xfs = xfBlock[1].match(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g) || [];
    /** @type {string[]} */
    const bds = bdBlock[1].match(/<border\b[^>]*?(?:\/>|>[\s\S]*?<\/border>)/g) || [];
    const bdOf = s => bds[+((/borderId="(\d+)"/.exec(xfs[s] || "") || [])[1] || 0)] || "";
    const strong = (b, side) => new RegExp(`<${side} style=.(?:medium|thick|double)`).test(b);
    const rowNo = r => +((/<row\b[^>]*?\br="(\d+)"/.exec(r) || [])[1] || 0);
    const cellsOf = r => { const out = {}, re = /<c r="([A-Z]+)\d+"([^>]*?)(\/>|>[\s\S]*?<\/c>)/g; let m;
      while ((m = re.exec(r))) out[m[1]] = { attrs: m[2], body: m[3], s: +((/\bs="(\d+)"/.exec(m[2]) || [])[1] || 0) };
      return out; };
    const made = {}, TOP = "<top " + 'style=' + '"medium"><color indexed="64"/></top>';   // XML 테두리 (화면 인라인 스타일 아님)
    const lineStyle = s => {
      if (made[s] != null) return made[s];
      let b = bdOf(s);
      if (!b || /^<border\b[^>]*\/>$/.test(b)) b = "<border><left/><right/><top/><bottom/><diagonal/></border>";
      b = /<top\b/.test(b) ? b.replace(/<top\b[^>]*?(?:\/>|>[\s\S]*?<\/top>)/, TOP) : b.replace(/(<bottom\b|<diagonal\b|<\/border>)/, TOP + "$1");
      bds.push(b);
      let xf = (xfs[s] || '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>').replace(/borderId="\d+"/, `borderId="${bds.length - 1}"`);
      xf = /applyBorder="/.test(xf) ? xf.replace(/applyBorder="\w+"/, 'applyBorder="1"') : xf.replace(/^<xf\b/, '<xf applyBorder="1"');
      xfs.push(xf);
      return (made[s] = xfs.length - 1);
    };
    const byCol = (a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
    for (const name of Object.keys(files).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))) {
      let sh = dec.decode(files[name]);
      const rows = sh.match(/<row\b[^>]*\/>|<row\b[^>]*>[\s\S]*?<\/row>/g) || [];
      const act = rows.find(r => r.indexOf("{{액션.") !== -1 || strIds.some(i => new RegExp(`t="s"[^>]*><v>${i}</v>`).test(r)));
      if (!act) continue;
      const R = rowNo(act), ac = cellsOf(act), cols = Object.keys(ac);
      if (cols.every(c => strong(bdOf(ac[c].s), "bottom"))) return bytes;
      const next = rows.find(r => rowNo(r) === R + 1), nc = next ? cellsOf(next) : {};
      if (cols.every(c => nc[c] && strong(bdOf(nc[c].s), "top"))) return bytes;
      cols.forEach(c => {
        const old = nc[c], s = lineStyle(old ? old.s : 0);
        nc[c] = old ? { ...old, attrs: /\bs="\d+"/.test(old.attrs) ? old.attrs.replace(/\bs="\d+"/, `s="${s}"`) : `${old.attrs} s="${s}"` } : { attrs: ` s="${s}"`, body: "/>" };
      });
      const body = Object.keys(nc).sort(byCol).map(c => `<c r="${c}${R + 1}"${nc[c].attrs}${nc[c].body}`).join("");
      sh = next ? sh.replace(next, () => next.replace(/\/>$/, "></row>").replace(/>[\s\S]*<\/row>$/, `>${body}</row>`))
        : sh.replace(act, () => `${act}<row r="${R + 1}" ht="6" customHeight="1">${body}</row>`);
      files[name] = enc.encode(sh);
      st = st.replace(/<cellXfs\b([^>]*?)>[\s\S]*?<\/cellXfs>/, (m0, at) => `<cellXfs${at.replace(/count="\d+"/, `count="${xfs.length}"`)}>${xfs.join("")}</cellXfs>`)
        .replace(/<borders\b([^>]*?)>[\s\S]*?<\/borders>/, (m0, at) => `<borders${at.replace(/count="\d+"/, `count="${bds.length}"`)}>${bds.join("")}</borders>`);
      files["xl/styles.xml"] = enc.encode(st);
      const blob = XlsxTemplate.zip(Object.keys(files).map(n => ({ name: n, data: files[n] })));
      return new Uint8Array(await blob.arrayBuffer());
    }
    return bytes;
  },

  // ---- 문서양식 설정 화면 (프로젝트 설정 › 문서양식) ----
  canEdit() { return Permission.isManager(); },
  renderSettings() {
    const box = document.getElementById("mtplBox");
    if (!box) return;
    const t = this.current(), edit = this.canEdit();
    const who = t.custom ? I18N.tf("올린 양식: {n} · {a}{b}", { n: t.name, a: DayUtil.show(t.at), b: t.by ? ` · ${t.by}` : "" }) : I18N.tf("기본 양식: {n}", { n: t.name });
    box.innerHTML = `<div class="mtpl-now"><b>${escapeHtml(who)}</b></div>
      <div class="mtpl-btns">
        ${edit ? `<button type="button" class="btn btn-sm" data-btn="excel-up" data-click="UiH.clickEl" data-click-args='["mtplInput"]'>📤 양식 업로드</button>` : ""}
        <button type="button" class="btn btn-sm" data-btn="excel-down" data-click="MeetingTemplate.downloadCurrent">📥 지금 양식 다운로드</button>
        ${edit && t.custom ? `<button type="button" class="btn btn-sm" data-btn="cancel" data-click="MeetingTemplate.reset">↩️ 기본 양식으로</button>` : ""}
      </div>
      <div class="lk-hint">${escapeHtml(I18N.t("회사 회의록 양식(xlsx)의 값이 들어갈 칸에 아래 이름을 {{이름}} 으로 적어 올립니다. 올린 양식은 [💾 저장]하면 기록되고 팀에 함께 전달됩니다 (프로젝트 백업 파일에 함께 저장됩니다). 올리기 · 되돌리기는 PM · 관리자만."))}</div>
      <details class="mtpl-keys"><summary>${escapeHtml(I18N.tf("자리표시 목록 ({n}개)", { n: this.KEYS.length }))}</summary>
        <table class="m-table"><tbody id="mtplKeysBody"></tbody></table></details>`;
    VList.render("mtplKeysBody", this.KEYS, { all: true, row: ([k, d]) => `<tr><td><code>${escapeHtml(k.split(" · ").map(x => `{{${x}}}`).join(" · "))}</code></td><td>${escapeHtml(d)}</td></tr>` });
    I18N.translateTree(box);
  },
  downloadCurrent() {
    const t = this.current();
    ExcelSync._triggerDownload(new Blob([t.bytes], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), t.name);
  },
  async upload(e) {
    const file = e && e.target && e.target.files ? e.target.files[0] : null;
    if (e && e.target) e.target.value = "";
    if (!file) return;
    if (!this.canEdit()) return showToast("⛔ 회의록 양식은 PM · 관리자만 바꿀 수 있습니다.");
    if (!/\.xlsx$/i.test(file.name)) return showToast("⚠️ 엑셀(xlsx) 양식만 올릴 수 있습니다.");
    if (file.size > this.MAX_BYTES) return showToast("⚠️ 양식 파일이 너무 큽니다 (1MB 까지).");
    const bytes = new Uint8Array(await file.arrayBuffer());
    // 올리기 전에 한 번 채워 봄 (양식이 깨졌거나 자리표시 오타가 있는지)
    let r;
    try { r = await XlsxTemplate.fill(bytes, this.values(this._sample())); }
    catch (err) { return showToast(I18N.tf("⚠️ 양식을 읽지 못했습니다: {m}", { m: err.message })); }
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    projectConfig.reportTemplates = Object.assign({}, projectConfig.reportTemplates, { meeting: { name: file.name, b64: btoa(bin), at: DayUtil.stamp(), by: (AuthManager.getCurrentUser() || {}).name || "" } });
    persistChanges();
    this.renderSettings();
    showToast(I18N.tf("📤 회의록 양식을 올렸습니다: {n}{w} — [💾 저장]하면 기록됩니다.", { n: file.name, w: r.unknown.length ? I18N.tf(" · 모르는 자리표시 {k}", { k: r.unknown.map(k => `{{${k}}}`).join(", ") }) : "" }));
  },
  reset() {
    if (!this.canEdit()) return;
    openConfirmDialog(I18N.t("올린 회의록 양식을 지우고 기본 양식으로 되돌릴까요? ([💾 저장]하면 기록됩니다)"), () => {
      const rt = Object.assign({}, projectConfig.reportTemplates);
      delete rt.meeting;
      projectConfig.reportTemplates = rt;
      persistChanges();
      this.renderSettings();
      showToast("↩️ 기본 회의록 양식으로 되돌렸습니다.");
    }, { ok: "기본값으로", kind: "warn" });
  },
  // 양식 확인용 예시 회의
  _sample() {   // i18n-ok: 엑셀 파일에 들어가는 글
    return { title: "예시 회의", system: "", date: "2027-01-01", startTime: "10:00", endTime: "11:00", location: "회의실", attendees: [{ dept: "PMO", name: "홍길동", role: "PM" }],
      agendas: [{ order: 1, title: "안건", discussion: "논의", decision: "결정" }], actionItems: [{ title: "할 일", owner: "홍길동", dueDate: "2027-01-08", status: "대기" }] };
  }
};
window.MeetingTemplate = MeetingTemplate;

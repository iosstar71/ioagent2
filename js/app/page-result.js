// =============================================================================
// IOSTAR-Lens 시험 페이지 — 2번 탭 읽기 결과 (요약 · 내용 오류(열 · 행) · 열 요약 · 앞부분 행)
// =============================================================================
/* global LensPage, LensUi, LensNotice, LensEngine, LensCols */
Object.assign(LensPage, {
  KIND_LABEL: { required: "빈 값 (필수)", type: "자료형", min: "최소값 미만", max: "최대값 초과", allowed: "허용 값 아님", unique: "중복" },

  async renderResult() {
    const r = this.loaded, box = document.getElementById("resultBox");
    if (!r) return;
    const rep = r.report, t = r.timing;
    const badge = document.getElementById("badgeErr");
    badge.textContent = rep.errorTotal ? LensUi.fmtInt(rep.errorTotal) : "";
    badge.className = "badge" + (rep.errorTotal ? " bad" : "");
    const kpi = (k, v, d, cls) => '<div class="kpi ' + (cls || "") + '"><div class="k">' + k + '</div><div class="v">' + v + '</div><div class="d">' + (d || "") + "</div></div>";
    const canSave = !(r.meta.modelId || r.meta.fromIntervals);
    let h = '<div class="card"><div class="card-title">요약 ' + (canSave ? '<button type="button" class="btn" data-btn="save" data-act="saveDataset" title="자료 모델에서 쓰려면 표로 저장">이 PC 에 표로 저장</button> ' : "") + '<span class="help">' + LensUi.esc(r.fileName) + (r.info.sheet ? " · 시트 " + LensUi.esc(r.info.sheet) : "") + " · 메타정보 '" + LensUi.esc(r.meta.name) + "'" + (r.appended ? " · 더함" : "") + "</span></div>";
    h += '<div class="kpis">' +
      kpi("자료 행", LensUi.fmtInt(r.rowCount), "이번 파일 " + LensUi.fmtInt(rep.rows) + "행" + (rep.empty ? " · 빈 행 " + LensUi.fmtInt(rep.empty) : "")) +
      kpi("열", LensUi.fmtInt(r.columns.length), r.extra.length ? "파일에만 있는 열 " + r.extra.length + "개 (읽지 않음)" : "") +
      kpi("읽기 시간", LensUi.fmtMs(t.total), "초당 " + LensUi.fmtInt(rep.rows / (t.total / 1000)) + "행") +
      kpi("파일 크기", LensUi.fmtBytes(r.fileSize), r.info.kind === "xlsx" ? "엑셀" : "CSV " + (r.info.encoding || "")) +
      kpi("엔진 자료 크기", LensUi.fmtBytes(r.bytes.total), "열 " + LensUi.fmtBytes(r.bytes.columns) + " · 사전 " + LensUi.fmtBytes(r.bytes.dict)) +
      kpi("내용 오류", LensUi.fmtInt(rep.errorTotal), rep.dropped ? "뺀 행 " + LensUi.fmtInt(rep.dropped) : rep.errorTotal ? "그 칸은 빈 값으로 읽음" : "없음", rep.errorTotal ? "bad" : "ok") +
      "</div></div>";
    if (rep.rowLimit) {
      h += '<div class="card"><div class="notice is-open notice-warning"><span class="notice-icon">⚠</span><span class="notice-text">파일이 한도(' + LensUi.fmtInt(rep.rowLimit.limit) + "행)보다 커서 원본 " + LensUi.fmtInt(rep.rowLimit.stoppedAt - 1) + "행까지만 읽었습니다. 기간으로 나눈 파일을 쓰거나 8번 탭에서 한도를 바꾸세요.</span></div></div>";
    }
    if (rep.warnings && rep.warnings.length) {
      h += '<div class="card"><div class="card-title">주의 <span class="help">오류는 아니지만 값이 원본과 다를 수 있는 열</span></div>' +
        rep.warnings.map(w => '<div class="notice is-open notice-warning"><span class="notice-icon">⚠</span><span class="notice-text">' + LensUi.esc(w.name) + " (" + LensUi.fmtInt(w.count) + "행): " + LensUi.esc(w.msg) + "</span></div>").join("") + "</div>";
    }
    if (rep.errorTotal) {
      const byCol = {};
      rep.errorSummary.forEach(s => { (byCol[s.name] = byCol[s.name] || []).push(s); });
      h += '<div class="card"><div class="card-title">내용 오류 — 열별 <span class="help">메타정보의 자료형 · 검증 규칙에 맞지 않는 칸</span></div><div class="tbl-wrap"><table class="tbl"><thead><tr><th>열</th><th>오류 종류</th><th>건수</th></tr></thead><tbody>' +
        Object.keys(byCol).map(n => byCol[n].map((s, i) => "<tr><td>" + (i ? "" : LensUi.esc(n)) + "</td><td>" + LensUi.esc(this.KIND_LABEL[s.kind] || s.kind) + '</td><td class="num">' + LensUi.fmtInt(s.count) + "</td></tr>").join("")).join("") +
        "</tbody></table></div></div>";
      h += '<div class="card"><div class="card-title">내용 오류 — 행별 <span class="help">원본 파일의 행 번호 · 열 위치 그대로' + (rep.truncated ? " (앞 " + LensUi.fmtInt(rep.errors.length) + "건만)" : "") + '</span><span class="gap"></span><button type="button" class="btn" data-btn="file-down" data-act="downloadErrors">오류 목록 CSV</button></div>' +
        '<div class="tbl-wrap"><table class="tbl"><thead><tr><th class="rn">행</th><th>열</th><th>열 이름</th><th>값</th><th>이유</th></tr></thead><tbody>' +
        rep.errors.slice(0, 300).map(e => '<tr><td class="rn">' + e.row + "</td><td>" + e.col + "</td><td>" + LensUi.esc(e.name) + '</td><td class="cell-bad">' + LensUi.esc(e.value) + "</td><td>" + LensUi.esc(e.msg) + "</td></tr>").join("") +
        "</tbody></table></div>" + (rep.errors.length > 300 ? '<div class="muted small mt-6">화면에는 300건까지 — 전체는 CSV 로</div>' : "") + "</div>";
    }
    h += '<div class="card"><div class="card-title">열 요약 <span class="help">빈 값 · 서로 다른 값 · 범위 — 어떤 자료든 처음 확인할 것</span></div><div class="tbl-wrap" id="profileBox"><div class="empty">계산 중…</div></div></div>';
    h += '<div class="card"><div class="card-title">앞부분 행 <span class="help">읽은 결과(코드를 다시 글자로 바꿔 표시)</span></div><div class="tbl-wrap" id="rowsBox"></div></div>';
    box.innerHTML = h;
    LensUi.on("downloadErrors", () => {
      const head = ["행", "열", "열 이름", "값", "이유"];
      LensUi.download(new Blob([this.csvOf(head, rep.errors.map(e => [e.row, e.col, e.name, e.value, e.msg]))], { type: "text/csv" }), "Lens_내용오류_" + r.fileName.replace(/\.[^.]+$/, "") + ".csv");
    });
    try {
      const [prof, rows] = await Promise.all([LensEngine.call("profile", { id: this.DS }), LensEngine.call("rows", { id: this.DS, limit: 50 })]);
      document.getElementById("profileBox").innerHTML = '<table class="tbl"><thead><tr><th>열</th><th>의미</th><th>자료형</th><th>빈 값</th><th>서로 다른 값</th><th>최소</th><th>최대</th><th>평균</th><th>많이 나온 값</th></tr></thead><tbody>' +
        prof.map(p => {
          const isDate = p.type === "date" || p.type === "datetime";
          const f = v => (v == null ? "" : isDate ? LensCols.fmtDate(v, p.type === "datetime") : LensUi.fmtNum(v));
          return "<tr><td>" + LensUi.esc(p.name) + "</td><td>" + LensCols.ROLE_LABEL[p.role] + "</td><td>" + LensCols.TYPE_LABEL[p.type] + '</td><td class="num">' + LensUi.fmtInt(p.blank) + '</td><td class="num">' + (p.distinct != null ? LensUi.fmtInt(p.distinct) : "") +
            '</td><td class="num">' + f(p.min) + '</td><td class="num">' + f(p.max) + '</td><td class="num">' + (isDate ? "" : f(p.mean)) + "</td><td>" + LensUi.esc((p.top || []).map(x => x[0] + " (" + LensUi.fmtInt(x[1]) + ")").join(", ")) + "</td></tr>";
        }).join("") + "</tbody></table>";
      document.getElementById("rowsBox").innerHTML = '<table class="tbl"><thead><tr><th class="rn">행</th>' + rows.columns.map(c => "<th>" + LensUi.esc(c) + "</th>").join("") + "</tr></thead><tbody>" +
        rows.rows.map(r2 => '<tr><td class="rn">' + r2[0] + "</td>" + r2.slice(1).map(v => '<td class="' + (typeof v === "number" ? "num" : "") + '">' + LensUi.esc(typeof v === "number" ? LensUi.fmtNum(v, 4) : v) + "</td>").join("") + "</tr>").join("") + "</tbody></table>";
    } catch (e) { this.fail(e, "열 요약"); }
  }
});

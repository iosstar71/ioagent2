// =============================================================================
// S-Curve 차트 엔진: 프로젝트 전 기간(시작일~종료일 전체 주차) 표시 및 화면 폭 기반 자동 폰트/여백 축소
// =============================================================================
const DashboardChart = {
  // 프로젝트 기간을 주차로 (주 시작 요일에 맞춤, 시작일부터 종료일까지 모두 — 한도는 안전용 약 20년)
  _weeksOf(minDate, validStartDay, maxDate) {
    const weeks = [];
    const cur = DayUtil.weekStart(minDate, validStartDay);

    let weekGuard = 0;
    while (cur <= maxDate && weekGuard < 1100) {
      const weekEnd = new Date(cur);
      weekEnd.setDate(weekEnd.getDate() + 6);
      const mNum = cur.getMonth() + 1;
      const dNum = cur.getDate();
      weeks.push({
        weekNo: weekGuard + 1,
        start: new Date(cur),
        end: weekEnd,
        shortLabel: `${mNum}/${dNum}`,
        monthNum: mNum
      });
      cur.setDate(cur.getDate() + 7);
      weekGuard++;
    }
    return weeks;
  },

  _keptSeries({ last, plan, actual, estTo }) {
    return { achieveRates: plan.map((p, i) => (actual[i] === null ? null : WBSEngine.progressOf(p, actual[i]).rate)), repIdx: last, planCurve: plan, actualCurve: actual, estTo };
  },
  // 주차마다 계획 · 실적 · 달성률 (보고 기준일 뒤의 실적은 비움)
  //  plan: 저장된 전체 계획선 (예전 작성 완료본)
  _series({ roots, rows, repDate, weeks, now, currentActual, plan }) {
    const planCurve = [];
    const actualCurve = [];
    const achieveRates = [];

    // 최하위 Task 기준으로 주차마다 계획 · 실적을 다시 계산 (실적 = 그 주에 등록한 값, 기록 전의 주는 추정 — 점선)
    const leaves = WBSEngine.leafShares(WBSEngine.rootShares(roots), rows);
    const repIso = DayUtil.iso(repDate);
    const ends = weeks.map(wk => DayUtil.iso(wk.end));
    const repIdx = weeks.reduce((n, wk, i) => (wk.start <= repDate ? i : n), -1);   // 기준일이 든 주 (기간이 지났으면 마지막 주)
    const liveRef = repIso === projectConfig.reportDate;   // 지난 주차 보기면 Task 의 계획(%)이 그날 값이 아니므로 날짜로 계산
    const ats = weeks.map((wk, i) => wk.start <= repDate ? (ends[i] < repIso ? ends[i] : repIso) : null);
    const [repPlan] = WBSEngine.planSums(leaves, [repIso]);
    const pSums = WBSEngine.planSums(leaves, ends), act = WBSEngine.actualSums(leaves, ats, repIso);
    weeks.forEach((wk, idx) => {
      // 기준일이 든 주는 계획도 기준일까지 — 실적은 기준일, 계획은 주말로 견주면 달성률이 배너보다 낮게 나옴
      //  정수로 만든 뒤 나누지 않음 — 초반에는 계획 1.4 → 1, 실적 1.6 → 2 가 되어 달성률이 150% 로 뜀
      const weekPlan = idx !== repIdx ? (plan && plan.length === weeks.length ? plan[idx] : pSums[idx]) : liveRef ? now.plan : repPlan;
      planCurve.push(weekPlan);

      if (wk.start <= repDate) {
        const at = ats[idx];
        const actVal = at === repIso ? currentActual : act.sums[idx];
        actualCurve.push(actVal);
        achieveRates.push(WBSEngine.progressOf(weekPlan, actVal).rate);
      } else {
        actualCurve.push(null);
        achieveRates.push(null);
      }
    });
    return { achieveRates, repIdx, planCurve, actualCurve, estTo: act.est.lastIndexOf(true) };   // estTo: 추정인 마지막 주
  },

  // 가로 눈금선과 비율 글자 — 진척률 · 달성률이 같은 눈금(0 ~ 130%)이라 축은 하나, 무엇인지는 범례(_drawLegend)에만
  _drawAxes(ctx, C, pad, h, w) {
    ctx.strokeStyle = C.grid;
    ctx.fillStyle = C.axis;
    ctx.font = "10px sans-serif";
    ctx.textAlign = "right";
    [0, 25, 50, 75, 100, Metrics.RATE_AXIS].forEach(i => {
      const y = pad.top + h - (h * (i / Metrics.RATE_AXIS));
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + w, y);
      ctx.stroke();
      ctx.fillText(`${i}%`, pad.left - 6, y + 3);
    });
  },

  // 범례 → 끝나는 x
  _drawLegend(ctx, C, pad, est) {
    let x = pad.left;
    ctx.font = "11px sans-serif";
    ctx.textAlign = "left";
    [["계획", C.plan, 3], ["실적", C.actual, 4]].concat(est ? [["실적 추정 (주별 기록 전)", C.actual, 4, "", 1]] : [], [["달성률", C.rateFill, 10, C.rateLine]]).forEach(([name, fill, th, line, dash]) => {
      const bw = line ? 10 : 18, text = I18N.t(name);
      ctx.fillStyle = fill;
      if (dash) [0, 7, 14].forEach(d => ctx.fillRect(x + d, 10 - th / 2, 4, th));
      else ctx.fillRect(x, 10 - th / 2, bw, th);
      if (line) { ctx.strokeStyle = line; ctx.lineWidth = 0.8; ctx.strokeRect(x, 10 - th / 2, bw, th); }
      ctx.fillStyle = C.axis;
      ctx.fillText(text, x + bw + 5, 14);
      x += bw + 5 + ctx.measureText(text).width + 16;
    });
    return x;
  },

  // 달성률 막대
  _drawRateBars({ achieveRates, pad, stepX, h, ctx, C, barWidth, repIdx, rateFontSize }) {
    // 3. 달성률 막대 그래프 — 숫자는 겹치지 않는 간격으로만 (기준일 주는 늘 표시, 그 옆은 비움)
    ctx.font = `bold ${rateFontSize}px sans-serif`;
    const every = Math.max(1, Math.ceil((ctx.measureText("100.0%").width + 3) / stepX));
    achieveRates.forEach((rate, i) => {
      if (rate !== null) {
        const x = pad.left + i * stepX;
        const barH = h * Math.min(1, rate / Metrics.RATE_AXIS);
        const y = pad.top + h - barH;

        ctx.fillStyle = C.rateFill;
        ctx.fillRect(x - barWidth / 2, y, barWidth, barH);
        ctx.strokeStyle = C.rateLine;
        ctx.lineWidth = 0.8;
        ctx.strokeRect(x - barWidth / 2, y, barWidth, barH);
      }
    });
    // 숫자: 기준일 주 → 축을 넘은 주(막대는 축 끝까지만) → 일정 간격 순으로, 겹치지 않는 자리에만
    const used = [], put = i => {
      if (achieveRates[i] === null || achieveRates[i] === undefined || used.some(u => Math.abs(u - i) < every)) return;
      used.push(i);
      ctx.fillStyle = C.rateText;
      ctx.textAlign = "center";
      ctx.fillText(`${Metrics.f1(achieveRates[i])}%`, pad.left + i * stepX, pad.top + h - h * Math.min(1, achieveRates[i] / Metrics.RATE_AXIS) - 3);
    };
    put(repIdx);
    achieveRates.forEach((rate, i) => { if (rate > Metrics.RATE_AXIS) put(i); });
    achieveRates.forEach((rate, i) => { if (i && i % every === 1 % every) put(i); });   // 첫 주는 왼쪽 축 글자와 겹쳐서 건너뜀
  },

  // 계획(회색) · 실적(굵은 선) 곡선
  _drawLines({ ctx, C, planCurve, pad, stepX, h, actualCurve, estTo }) {
    // 4. 누적 계획 진척률 곡선 (전 기간 1월~12월 회색 실선)
    ctx.beginPath();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = C.plan;
    planCurve.forEach((val, i) => {
      const x = pad.left + i * stepX;
      const y = pad.top + h - (h * (val / Metrics.RATE_AXIS));
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // 계획 포인트 점 (전 기간 표시)
    planCurve.forEach((val, i) => {
      const x = pad.left + i * stepX;
      const y = pad.top + h - (h * (val / Metrics.RATE_AXIS));
      ctx.fillStyle = C.sub;
      ctx.beginPath();
      ctx.arc(x, y, stepX < 18 ? 1.8 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    });

    // 5. 누적 실적 진척률 곡선 (녹색 실선 및 포인트)
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = C.actual;
    // 주별 기록 전의 추정 구간은 점선, 그 뒤는 실선
    const at = i => [pad.left + i * stepX, pad.top + h - (h * (actualCurve[i] / Metrics.RATE_AXIS))], line = (from, to, dash) => {
      ctx.beginPath();
      ctx.setLineDash(dash);
      for (let i = from; i <= to; i++) { if (i === from) ctx.moveTo(...at(i)); else ctx.lineTo(...at(i)); }
      ctx.stroke();
    };
    const last = actualCurve.filter(v => v !== null).length - 1, mid = Math.min(last, estTo + 1);
    if (estTo >= 0) line(0, mid, [5, 4]);
    line(estTo >= 0 ? mid : 0, last, []);

    actualCurve.forEach((val, i) => {
      if (val !== null) {
        const x = pad.left + i * stepX;
        const y = pad.top + h - (h * (val / Metrics.RATE_AXIS));
        ctx.fillStyle = C.actual;
        ctx.beginPath();
        ctx.arc(x, y, stepX < 18 ? 2.5 : 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    });
  },

  // 아래 주차 글자
  _drawWeekLabels({ ctx, C, xLabelFontSize, weeks, pad, stepX, h }) {
    // 6. X축 전 기간 주차 레이블 표시 (화면에 모자라면 글씨 크기를 자동 축소하고 2줄 교차 배치하여 53주 전 기간 모두 식별 가능)
    ctx.fillStyle = C.label;
    ctx.textAlign = "center";
    ctx.font = `${xLabelFontSize}px sans-serif`;

    // 1년(60주)이 넘으면 주마다 글자를 쓰지 않고 달이 바뀌는 주에만 (1월 · 처음은 연도까지)
    const longRange = weeks.length > 60;
    weeks.forEach((wk, i) => {
      const x = pad.left + i * stepX;
      if (longRange) {
        if (i > 0 && wk.monthNum === weeks[i - 1].monthNum) return;
        const yy = String(wk.start.getFullYear()).slice(2);
        if (C.grid) ctx.strokeStyle = C.grid;   // 테마 색 (없으면 위에서 정한 선 색 그대로)
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, pad.top + h);
        ctx.lineTo(x, pad.top + h + 4);
        ctx.stroke();
        ctx.fillText(i === 0 || wk.monthNum === 1 ? `${yy}.${wk.monthNum}` : `${wk.monthNum}`, x, pad.top + h + 14);
        return;
      }
      // 눈금 틱 표시
      ctx.strokeStyle = C.grid;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, pad.top + h);
      ctx.lineTo(x, pad.top + h + 4);
      ctx.stroke();

      // 주차 간격이 좁을 때(예: 52주) 글씨 크기를 줄이고 홀수/짝수 행 높이를 위아래로 어긋나게 배치해 겹침 없이 모든 주차 표시
      const yOffset = (stepX < 24 && i % 2 === 1) ? (pad.top + h + 25) : (pad.top + h + 14);
      ctx.fillText(wk.shortLabel, x, yOffset);
    });
  },

  // 보고 기준일 세로 점선
  _drawRepLine({ weeks, repDate, pad, stepX, ctx, C, h, reportDateStr }) {
    // 7. 보고기준일 수직 점선 표시
    let repIndex = weeks.findIndex(wk => wk.end >= repDate);
    if (repIndex < 0) repIndex = weeks.length - 1;
    if (repIndex >= 0) {
      const rx = pad.left + repIndex * stepX;
      ctx.strokeStyle = C.today;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(rx, pad.top);
      ctx.lineTo(rx, pad.top + h);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = C.today;
      ctx.font = "bold 10px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(I18N.t(I18N.tf("기준일({d})", { d: reportDateStr || projectConfig.reportDate })), rx, pad.top - 10);
    }
  },

  // saved: 작성 완료한 주간보고에 저장된 곡선 (WeeklyExport.savedCurve) — 있으면 지금 WBS 로 다시 계산하지 않음
  renderSCurve(canvasId, wbsData, reportDateStr, weekStartDayArg, selectedSystem = "ALL", saved = null) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const parent = canvas.parentElement;
    const parentWidth = (parent && parent.clientWidth > 0) ? parent.clientWidth : (canvas.clientWidth || 960);
    const parentHeight = (parent && parent.clientHeight > 0) ? parent.clientHeight : (canvas.clientHeight || 280);

    canvas.width = Math.max(360, parentWidth);
    canvas.height = Math.max(210, parentHeight);
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    let targetTasks = [];
    if (selectedSystem === "ALL") {
      targetTasks = wbsData.filter(d => d.level === 1);
    } else {
      targetTasks = wbsData.filter(d => d.system === selectedSystem && (d.level === 2 || (d.level === 1 && d.isLeaf)));
      if (targetTasks.length === 0) targetTasks = wbsData.filter(d => d.system === selectedSystem && d.level === 1);
    }

    let minDate = DayUtil.day(DayUtil.prjStart()), maxDate = DayUtil.day(DayUtil.prjEnd());

    const repDate = DayUtil.day(reportDateStr || DayUtil.rep());
    const targetStartDay = parseInt(weekStartDayArg !== undefined ? weekStartDayArg : (projectConfig && projectConfig.weekStartDay), 10);
    const validStartDay = isNaN(targetStartDay) ? 5 : targetStartDay;

    // 전 기간 주차 생성 (시작일부터 종료일까지 모든 주차 — 한도는 안전용 약 20년)
    const kept = saved && saved.actual ? saved : null, from = kept && DayUtil.day(kept.from);
    const weeks = kept ? this._weeksOf(from, from.getDay(), DayUtil.day(DayUtil.addDays(kept.from, kept.plan.length * 7 - 1))) : this._weeksOf(minDate, validStartDay, maxDate);

    const totalWeeks = weeks.length;
    const pad = { top: 44, right: 24, bottom: totalWeeks > 35 ? 48 : 40, left: 42 };
    const w = Math.max(120, canvas.width - pad.left - pad.right);
    const h = Math.max(90, canvas.height - pad.top - pad.bottom);

    // 지금 값 = 현황 배너 · 표와 같은 함수 (서브시스템 하나면 그 L1)
    const roots = targetTasks.length && targetTasks.every(t => t.level === 1) ? targetTasks : wbsData.filter(d => d.system === selectedSystem && d.level === 1);
    const now = WBSEngine.weightedProgress(roots);
    const currentActual = now.actual;

    const { achieveRates, repIdx, planCurve, actualCurve, estTo } = kept ? this._keptSeries(kept) : this._series({ roots, rows: wbsData, repDate, weeks, now, currentActual, plan: saved && saved.plan });

    const C = ChartTheme.get();
    this._drawAxes(ctx, C, pad, h, w);

    const stepX = w / Math.max(1, totalWeeks - 1);
    // 주차 수에 따라 막대 폭 및 폰트 크기 자동 축소
    const barWidth = Math.max(3, Math.min(18, stepX * 0.55));
    const rateFontSize = stepX < 16 ? 7 : (stepX < 24 ? 8 : 9.5);
    const xLabelFontSize = stepX < 14 ? 7 : (stepX < 20 ? 8 : (stepX < 28 ? 9 : 10));

    this._drawRateBars({ achieveRates, pad, stepX, h, ctx, C, barWidth, repIdx, rateFontSize });

    this._drawLines({ ctx, C, planCurve, pad, stepX, h, actualCurve, estTo });

    this._drawWeekLabels({ ctx, C, xLabelFontSize, weeks, pad, stepX, h });

    // 맨 윗줄: 왼쪽 범례, 오른쪽 전체 기간 (좁으면 기간은 뺌)
    const legendEnd = this._drawLegend(ctx, C, pad, estTo >= 0);
    ctx.fillStyle = C.axis;
    ctx.font = "9.5px sans-serif";
    ctx.textAlign = "right";
    const range = I18N.tf("전 기간 표시: {a} ~ {b} (총 {n}주)", { a: (kept && kept.start) || DayUtil.prjStart(), b: (kept && kept.end) || DayUtil.prjEnd(), n: totalWeeks });
    if (legendEnd + ctx.measureText(range).width + 16 < pad.left + w) ctx.fillText(range, pad.left + w, 14);

    this._drawRepLine({ weeks, repDate, pad, stepX, ctx, C, h, reportDateStr });
  }
};

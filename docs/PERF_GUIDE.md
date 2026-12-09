# 화면 속도 개선 가이드 — SimpleL 1.9.23 ~ 1.9.28 에서 한 것 (Cost 등 제품군 공통)

SimpleL 에서 실제 현장 규모(인원 20 · WBS 1,000줄 · 요구사항 50 · 서브시스템 5+)로 재 보니 쓸 수 없을 만큼 느렸다.
원인과 고친 방법을 정리해 PM Hub Cost 등 같은 제품군 프로그램에 그대로 옮겨 쓸 수 있게 한다.
코드는 모두 SimpleL 저장소(`iosstar71/ioagent2`, 브랜치 `iostar-pm-standalone`)에 있다.
Cost 에 옮긴 결과와 Cost 에서 더한 방법(바뀐 부분만 다시 그리기 · 엑셀 압축 저장 · 화면 밖 영역 건너뛰기 · 많은 줄 접기)은 `docs/PERF_COST.md`.

## 1. 결과 (느린 PC = CPU 4배 느리게, WBS 1,025줄)

| 측정 | 전 | 후 |
|---|---|---|
| WBS 처음 열기 | 12.5초 | 0.38초 |
| Gantt 처음 열기 | 10.7초 | 0.43초 |
| WBS 에서 테마 바꾸기 | 7.6초 | 0.15초 |
| 가벼운 화면(요구사항 등) 전환 | 0.5~2초 | 0.08~0.18초 (같은 조건의 Cost 0.04~0.34초) |
| 문서 전체 화면 요소 수 | 약 13.9만 개 | 약 1만 개 |
| 샘플 128줄 WBS 다시 열기 | 0.35초 | 0.06초 |

## 2. 왜 느렸나 — 원인 4가지

1. **강제 배치 계산**: 화면 요소를 고친 직후 `offsetHeight` · `innerText` · `getBoundingClientRect` 를 읽으면, 브라우저가 그 자리에서 문서 전체의 스타일 · 위치를 다시 계산한다. 화면 요소가 많을수록 오래 걸린다. 큰 WBS 가 문서에 있으면 한 번에 약 1초가 걸렸다.
2. **숨은 화면도 일함**: 탭을 숨겨도(`display:none`) 요소는 문서에 남는다. 그래서 문서 전체를 훑는 `document.querySelectorAll`, 루트 변수 쓰기(`document.documentElement.style.setProperty`), 테마 바꾸기는 숨은 WBS · Gantt 수만 개까지 건드린다. **가벼운 화면이 느린 이유가 이것**이다. 그 화면의 자료는 다시 그리지 않아도 문서 전체 작업이 숨은 요소에 비례해 길어진다.
3. **한 줄에 요소가 너무 많음**: WBS 한 줄 약 66개(입력칸 11 · 단추 10), Gantt 한 줄 약 60개(칸마다 경계선 div). 1,000줄이면 13만 개가 넘는다.
4. **같은 일을 여러 번**: 저장 표시를 갱신할 때 도구 막대마다 "저장 안 한 변경" 비교를 따로 돌림. 테마를 바꾸면 숨은 화면까지 모두 다시 그림.

> 가상 스크롤을 써도 메모리에 1,000줄이 남아 느린 것 아니냐는 질문이 있었다. **자료(JS 배열) 1,000줄은 남지만 화면 요소는 보이는 줄 + 여유분(약 60줄)만** 있다. 느림의 원인은 자료가 아니라 화면 요소 수이므로 효과가 있다.

## 3. 규칙 — 화면 전환 경로(탭 열기 · 테마 · 저장 표시)에서 하지 않을 것

| 하지 말 것 | 대신 |
|---|---|
| `document.querySelectorAll(...)` 로 문서 전체 훑기 | 정해진 요소는 한 번 찾아 두기(캐시), 아니면 지금 화면 안에서만 찾기 |
| 고친 뒤 바로 `offsetHeight` · `innerText` · `getBoundingClientRect` 읽기 | 읽기를 모아 다음 프레임에 한 번 → 그다음 쓰기 (§4-2) |
| 루트(`html`)에 CSS 변수 쓰기 | 그 값을 쓰는 상자에만 쓰기, 값이 바뀔 때만 |
| 숨은 화면 그리기 | 열 때 그리기 (보이는 화면만) |
| 같은 비교 · 계산을 조각마다 반복 | 한 번 계산해 나눠 쓰기 |
| `innerText` 로 글자 넣기 | `textContent`, 그리고 값이 같으면 쓰지 않기 |

## 4. 기법별 정리 (SimpleL 코드 위치)

### 4-1. 요소 캐시 · 범위 좁히기
- `TabDom`(`static/js/common/tabs-theme.js`): 탭 화면(pane) · 탭 단추를 처음 한 번 찾아 두고 다시 씀
- `GShell._btn`(`common/g-shell.js`): `.tab-bar` 단추 캐시

```js
// 전: 탭을 열 때마다
document.querySelectorAll(".tab-pane").forEach(p => p.classList.toggle("active", p.id === id));
// 후: 한 번 찾아 둠
const TabDom = { panes: null, list() { return this.panes || (this.panes = [...document.querySelectorAll(".tab-pane")]); } };
TabDom.list().forEach(p => p.classList.toggle("active", p.id === id));
```

### 4-2. 읽기와 쓰기를 섞지 않기 (`OverflowCheck`, `core/grid-paste-view.js`)
줄마다 "글자가 잘렸나(scrollWidth > clientWidth)"를 읽고 바로 "…" 배지를 붙이면 줄 수만큼 배치 계산이 일어난다. 모아 두었다가 다음 프레임에 **모두 읽은 뒤 쓴다**.

```js
var OverflowCheck = {
  _q: [],
  add(inp, onCut) { this._q.push([inp, onCut]); if (this._q.length === 1) requestAnimationFrame(() => this._run()); },
  _run() {
    const q = this._q; this._q = [];
    q.filter(([i]) => i.isConnected && i.clientWidth > 0 && i.scrollWidth > i.clientWidth + 2)   // 읽기만
     .forEach(([, f]) => f());                                                                   // 그다음 쓰기만
  }
};
```

### 4-3. 높이 변수는 필요한 상자에만, 바뀔 때만 (`StickyTop`, `common/page-layout.js`)
- 전: 탭을 열 때마다 머리줄 높이를 읽어 루트에 `--view-h` 를 썼다. 읽기 1번(강제 배치)과 문서 전체의 스타일 다시 계산 1번이 생긴다.
- 후: `ResizeObserver` 가 크기가 바뀔 때만 알려 주고, 그 값을 쓰는 화면(`.rp-fixed-card` 가 있는 화면)의 `.pane-body` 에만 쓴다.

### 4-4. 숨은 화면은 그리지 않고, 테마는 보이는 화면만 (`ScreenRender`, `tabs-theme.js`)
- 탭을 열 때 그 화면만 그린다(`ScreenRender.MAP`). 자료가 바뀌면 보이는 화면만 다시 그리고, 나머지는 열 때 그린다.
- 테마를 바꿀 때 다시 그려야 하는 화면은 차트 · 캔버스처럼 색을 JS 로 정하는 것뿐이다(`THEME_REDRAW = [dashboard, gantt, progress-v2, ops-v2]`). 그것도 지금 보이는 화면만 다시 그린다. CSS 변수로 칠한 화면은 다시 그리지 않아도 바뀐다.
- 테마 저장은 화면을 먼저 바꾼 다음 프레임에 한다: `requestAnimationFrame(() => setTimeout(() => SyncManager.saveSettingsQuiet({ noRender: true }), 0))`

### 4-5. 같은 비교는 한 번 (`SyncUI.refreshIndicators`, `core/data-store.js`)
- 전: "저장 안 한 변경 n건" 표시가 도구 막대마다 `diff()` 를 돌렸다.
- 후: `diff()` 를 한 번 돌려 막대마다 개수만 세고, `textContent` 가 같으면 쓰지 않는다.

### 4-6. 보이는 줄만 그리기 — 가상 스크롤 (`WbsVirtual`, `modules/wbs/wbs-table.js`)
**뼈대**: 표 위아래에 빈 줄(높이만 있는 spacer) 2개를 두고, 그 사이에 보이는 줄과 위아래 여유분만 그린다.

```js
draw(force) {
  const rowH = this.rowH || 34;                          // 첫 그리기에서 실제 줄 높이를 한 번 잼
  const top = Math.max(0, box.scrollTop - headH);
  const vFirst = Math.floor(top / rowH), vLast = Math.min(n, Math.ceil((top + box.clientHeight) / rowH));
  // 보이는 줄이 이미 그린 범위 안쪽(가장자리 MARGIN 줄 안)이면 다시 그리지 않음 → 휠 한 칸마다 다시 그리지 않음
  if (!force && inside(vFirst, vLast, this._range, MARGIN)) return;
  const first = Math.max(0, vFirst - BUFFER), last = Math.min(n, vLast + BUFFER);
  tbody.innerHTML = pad() + items.slice(first, last).map(rowHtml).join("") + pad();
  padTop.style.height = first * rowH + "px"; padBottom.style.height = (n - last) * rowH + "px";
}
// 스크롤은 프레임마다 한 번만
box.addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); }, { passive: true });
```

**정한 값**: 60줄을 넘을 때만 켬(`THRESHOLD`), 여유 20줄(`BUFFER`), 가장자리 4줄(`MARGIN`). 60줄 이하는 전부 그려도 차이가 없다. 처음 기준은 200줄이었는데, 257줄을 전부 그리면 3.3초가 걸려 1,000줄을 가상으로 그릴 때보다 느렸다. 그래서 60줄로 낮췄다.

**꼭 같이 해야 하는 것** (빠뜨리면 생긴 문제):

| 할 것 | 안 하면 |
|---|---|
| 줄 높이를 CSS 로 고정(`white-space:nowrap`) | 줄 높이가 달라 스크롤 위치와 그릴 줄이 어긋남 |
| 다시 그리기 전에 표 안 포커스를 `blur()`로 확정하고, 그린 뒤 같은 칸으로 되돌림 | 입력하다 스크롤하면 친 글자가 사라짐 |
| 표 상자에 `overflow-anchor: none` | 줄 높이가 조금 바뀔 때 브라우저가 스크롤을 옮기고, 그 때문에 다시 그리며 열어 둔 입력칸이 닫힘 |
| 입력칸에 포커스를 줄 때 `focus({ preventScroll: true })` | 포커스가 스크롤을 일으켜 같은 문제 |
| 필터 · 정렬은 화면이 아니라 **자료 목록**에 적용한 뒤 그 목록을 넘김 | 화면 밖 줄이 필터에서 빠짐 |
| 화면 요소 수를 세던 코드(이전 · 다음, 건수, 찾기)를 자료 목록 기준으로(`WbsVirtual.items` · `ids()` · `has()`) | 그려진 60줄만 셈 |
| 화면 밖 줄로 가야 할 때 스크롤해 그리기(`reveal(id)`) | 상세 패널 이동 · 체크할 일에서 연 Task 가 안 보임 |

Gantt 도 같은 방식이다(`GanttRenderer._vdraw`, 200줄 넘을 때). 왼쪽 트리와 오른쪽 막대 두 상자에 같은 범위를 그린다.

### 4-7. 편집할 때만 입력칸 (`WbsLazyEdit`, `wbs-table.js`)
입력칸 · 선택 상자(특히 날짜 입력)는 글자보다 훨씬 무겁다. 평소에는 **같은 자리 · 같은 폭의 글자**(`span.wbs-ed`)로 보여 준다. 원래 입력칸 HTML 은 `data-ed` 속성에 담아 둔다. 누르거나 Tab 으로 들어오면 그 자리에서 원래 입력칸으로 바꾼다. 값 저장은 원래 입력칸의 `data-change` 처리를 그대로 쓰므로 저장 · 계산 코드를 고칠 필요가 없다.

```js
wrap(html)   // 줄 HTML 의 <select>, <input> → <span class="wbs-ed" tabindex="0" data-ed="원래 태그">보이는 값</span>
             // readonly · disabled 는 data-ed 없이 글자만
open(span, byPointer) {
  const tpl = document.createElement("template"); tpl.innerHTML = span.getAttribute("data-ed");
  const el = tpl.content.firstElementChild; span.replaceWith(el);
  el.focus({ preventScroll: true });
  if (byPointer && el.type === "date" && el.showPicker) el.showPicker();   // 날짜는 달력까지 바로
}
bind(tbody) {   // 표에 한 번만
  tbody.addEventListener("mousedown", e => { const sp = e.target.closest(".wbs-ed[data-ed]"); if (sp) { e.preventDefault(); this.open(sp, true); } });
  tbody.addEventListener("focusin",   e => { const sp = e.target.closest(".wbs-ed[data-ed]"); if (sp) this.open(sp, false); });
}
```
- 전제: 값 바꿈 처리가 **문서 단위 위임**(document 에 이벤트 하나, `data-change` 속성으로 구분)이어야 새로 끼운 입력칸이 바로 동작한다.
- 글자 칸 모양: 입력칸과 같은 테두리 · 폭(`.wbs-ed[data-ed]` 에 `--line` 테두리, 날짜는 94px). 토 · 일 · 기간 밖 · 가중치 경고 표시는 클래스를 그대로 옮겨 유지.

### 4-8. 반복 장식 요소 → 배경 무늬 (Gantt 칸 경계선)
줄마다 칸 수만큼 그리던 경계선 div(줄당 약 60개)를 없애고, 줄 하나에 배경 무늬를 줬다. 칸 폭은 상자에 변수 하나로 넣는다.
```css
.gantt-row.gantt-crow { background-image: repeating-linear-gradient(to right,
  transparent 0, transparent calc(var(--gantt-col-w, 72px) - 1px),
  rgba(148,163,184,.22) calc(var(--gantt-col-w, 72px) - 1px), rgba(148,163,184,.22) var(--gantt-col-w, 72px)); }
```

### 4-9. 1.9.29 에서 더한 것 (Cost 문서 `PERF_COST.md` 에서 가져온 것 + 새로 찾은 것)

| 기법 | 어디 | 결과 (느린 PC, WBS 1,024줄) |
|---|---|---|
| **내려받기 직전 압축** — 엑셀 · 워드 · PPT 는 지금처럼 압축 없이(Store) 만들고, `ExcelSync._triggerDownload` 에서 `ZipPack.compress` 가 브라우저 내장 `CompressionStream("deflate-raw")` 로 다시 묶음. 만드는 코드(동기)는 그대로 | `modules/dataio/zip-pack.js` | 샘플: 전체 자료 엑셀 369KB → 41KB, 주간보고 PPT 984KB → 77KB, 주간보고 Word 288KB → 69KB |
| **화면 밖 구역 건너뛰기** `content-visibility: auto; contain-intrinsic-size: auto 480px` (인쇄 때 `visible`) | 주간보고 보기의 구역 `.wv-sec` (`components.css`) | 주간보고 보기 197ms → 46ms. Phase 진척에는 효과가 작아(JS 가 대부분) 넣지 않음 |
| **고르기 상자 목록은 쓸 때 채우기** — 선택지 수백~1,000개 상자는 화면을 열 때마다 만들고 폭을 재느라 느림. 안내 한 줄만 두고 처음 누르거나 Tab 으로 들어올 때 채움 | 주간보고 [WBS Task 추가] (`WeeklyReportManager._fillAddSelects`) | 주간보고 열기 409 → 257ms, 작성 서브탭 236 → 130ms |
| **행마다 전체를 훑는 계산 없애기 (n²)** — "ID 가 `x.` 로 시작하는 행" 을 행마다 전체에서 찾던 것을 한 번 훑어 묶음(`WBSEngine.descendants`)으로 | `markLeafNodes` · `rollup` · `Baseline.annotate` | WBS 진척 · 날짜 칸 고치기 540ms → 250~280ms (rollup 한 번 68ms → 8ms, 보통 PC). 결과는 예전과 같음(단위 시험 · 1,024줄 비교) |

> 원인 찾는 순서 (1.9.29 에서 효과가 컸던 것): `node tools/measure_speed.js --rows 1000 --trace --profile <동작>` → trace 의 Layout 이 크면 화면 요소(특히 선택지 · 입력칸) 수, JS 가 크면 profile 의 상위 함수. **같은 계산이 줄 수의 제곱으로 느는지** 먼저 의심.

## 5. 재는 법 (Playwright)

**도구 (1.9.29)**: `node tools/measure_speed.js [--rows 1000] [--rate 4] [--runs 3] [--trace] [--profile] [동작 ...]` — 배포본을 /pprjmgmt 에서 열고 샘플 프로젝트를 더한 뒤(필요하면 WBS 를 1,000줄까지 늘림) 동작마다 가운데 값을 보임. 동작: `tab-<화면>` · `sub:<보고 서브탭>` · `theme:<이름>` · `edit:<WBS 칸>`(name · aProg · pStart) · `call:<객체.함수>`. `--save-big <파일.json>` 은 늘린 프로젝트를 JSON 으로 저장 ([JSON 열기] 로 열 수 있는 시험 자료 — 자동 번호로 ID 가 겹치지 않음)


"느린 PC" 기준으로 잰다. 개발 PC 는 너무 빨라 차이가 안 보인다.
```js
const cdp = await page.context().newCDPSession(page);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
const ms = await page.evaluate(async () => {
  const t = performance.now();
  GShell.go("tab-wbs");                                   // Cost 라면 탭 바꾸기 동작
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));   // 그린 뒤까지
  return performance.now() - t;
});
```
- **어디서 느린지**: `page.context().browser().startTracing(page, { categories: ["devtools.timeline", "disabled-by-default-devtools.timeline.stack"] })` → 결과에서 `UpdateLayoutTree` · `Layout` 이벤트의 시간과 **호출 위치(stack)**를 본다. 강제 배치 계산이면 그것을 부른 JS 줄이 찍힌다.
- 오래 걸린 작업 목록: `new PerformanceObserver(l => ...).observe({ type: "longtask" })`
- 화면 요소 수: `document.getElementsByTagName("*").length`
- 배포본에 CSP(`script-src 'self'`)가 있으면 `eval` 이 막힌다. 시험 코드는 이미 있는 함수(`DataRegistry.set` 등)를 불러 쓴다.

## 6. 속도 기준 시험 (E2E 에 넣어 둠)
- 1,000줄 자료를 만든다: 샘플의 줄을 복사해 늘림 → `DataRegistry.set("wbsData", arr)`. 끝나면 원래 자료로 되돌린다.
- **구조 확인**: 그려진 줄 ≤ 100, 입력칸 대신 글자 칸, 스크롤하면 다른 줄, 화면 밖 Task 열기(reveal), Gantt 도 보이는 줄만
- **동작 확인**: 가운데 줄 칸에 입력 → 스크롤 → 값이 남아 있는지
- **속도 기준 (CPU 4배)**: 큰 화면 처음 열기 < 1초, 그 밖 전환 · 테마 < 0.6초 (실제 0.1~0.43초, 흔들림 감안). 이보다 느려지면 원인부터 찾음

## 7. Cost 에 옮길 때 — 코드에서 본 곳 (v5-serverless 1.8.2, 2026-12-09)

Cost 는 구조가 다르다. 화면(패널)을 하나만 두고, 탭을 바꾸거나 값이 바뀌면 `render()` 가 계산을 다시 하고 패널 전체를 새로 그린다(`static/js/app/app.js`). **숨은 화면이 없으므로 §2 의 원인 2(숨은 화면)는 Cost 에 해당하지 않는다.** 지금 Cost 가 빠른 이유도 이것이다. 그래서 아래는 **큰 자료로 먼저 재 보고, 느린 것만** 고친다.

| 점검할 곳 | 내용 | 옮길 기법 |
|---|---|---|
| `common/grid.js` `Grid.freeze` | 표마다 머리 칸 너비를 읽고(`getBoundingClientRect`) 바로 `--fzN` 을 쓴 뒤, 다음 표에서 또 읽음 → 표 수만큼 강제 배치 계산. `render()` 한 번에 freeze 가 여러 번 불림(기억한 열 너비를 넣으면 `resizable` 이 다시, 경비 화면은 `alignMonths` 뒤 또 한 번) | §4-2: 모든 표를 먼저 읽고 한꺼번에 쓰기, render 당 한 번만 |
| `Grid.alignMonths` | 표마다 `front(t)` 읽기와 `th.style.width` 쓰기가 반복문 안에서 섞임 | §4-2: 읽기 반복 → 쓰기 반복으로 나누기 |
| 월별 입력 표(인력 · 경비 × 개월) | 입력칸 수 = 줄 × 개월. 예: 50줄 × 36개월 = 1,800칸. 칸마다 `<input>` | 줄 × 개월이 클 때 §4-7 편집할 때만 입력칸 (Cost 도 값 처리가 `document` 의 input · change 위임(`data-bind`)이라 그대로 맞음) |
| 값 하나 바꿀 때마다 `render()` | 계산 전체 + 패널 전체 innerHTML + freeze · 포커스 되돌리기 | 큰 자료에서 입력 반응이 0.1초를 넘을 때만: 바뀐 칸 · 합계만 고치는 길을 따로 두거나, 연달아 바뀌면 한 프레임에 한 번(`requestAnimationFrame`)으로 묶기 |
| `app.js` `setBarH` | 크기가 바뀔 때 루트에 `--topbar-h` · `--sticky-h` 를 씀 (ResizeObserver 라 전환마다는 아님) | 값이 같으면 쓰지 않기 정도 (§4-3) |
| `app.js:346` 포커스 되돌리기 | `document.querySelectorAll("[data-bind]")` 전체 훑기 | 패널 안에서만 찾기 (`$("panel").querySelector(...)`, 속성 선택자로 바로) |
| 줄 수가 아주 많은 표(인력 수백 명 등) | 현장 규모에 따라 | 60줄을 넘으면 §4-6 가상 스크롤 — Cost 는 왼쪽 고정 열(freeze)이 있어 spacer 줄에도 같은 칸 구조가 필요 |

**순서 제안**: ① Cost 의 현장 최대 규모(인력 수 · 개월 수 · 경비 줄)로 시험 자료 만들기 → ② §5 방법으로 탭 전환 · 값 입력 · 테마 시간 재기 → ③ 0.3초(느린 PC)를 넘는 것만 위 표에서 골라 고치기 → ④ §6 처럼 속도 기준을 E2E 에 넣기.

## 부록 — 같은 회차에 고친 "선택된 메뉴 색이 자꾸 바뀌던" 원인 (속도와 별개, 제품군 공통 교훈)
- CSS 를 `@layer base, layout, theme, grid, state` 로 나누면 **뒤 층이 항상 이긴다**(선택자 세기와 무관). 메뉴 색 규칙이 세 파일 · 두 층에 나뉘어 있어 패치마다 이기는 규칙이 바뀌었다.
- 고친 방법: 선택된 메뉴의 배경 · 글자색을 `themes.css` 의 `/* @menu-standard */` 블록 한 곳에만 둠, 다른 곳에 쓰면 `tools/check_ui_debt.py` 가 실패, E2E 가 세 테마의 실제 색을 확인.
- 교훈: "화면이 그대로인지" 비교 시험은 잘못된 모양도 통과시킨다. 표준 모양 자체를 확인하는 시험이 따로 필요하다.

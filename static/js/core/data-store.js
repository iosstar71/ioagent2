// =============================================================================
// 저장 · 새로고침 (SyncManager) — 두 판 공통
//  불러오는 순서: data-registry.js (DataRegistry · Partition · Permission) → project-context.js → data-backends.js (LocalBackend) · server-backend.js (ServerBackend)
//   → 이 파일 → sync-baseline.js (기준본 · 바뀐 것 찾기) → sync-ui.js (저장 상태 표시 · 툴바)
//  충돌 감지와 담당 서브시스템의 저장 권한을 같은 단위(파티션)로 봄
// =============================================================================
var SyncManager = {
  // baseline (key → Map(part → 비교 문자열)) · baselineVal (key → Map(part → 원본 값 복사) : 권한 없는 변경 원복 · 이력용)
  //  — 아래 Object.defineProperty 의 읽기 함수: 읽는 순간 미뤄 둔 기준본이 있으면 먼저 만듦 (ensureBaseline)
  _base: {},
  _baseVal: {},
  _pendingBase: null,
  _baseJob: null,
  baseRevs: {},     // key → {part: rev}
  _busy: false,

  // 화면(탭)별 저장/새로고침 대상 데이터셋
  TAB_KEYS: {
    "tab-mywork": null,
    "tab-dashboard": ["wbsData", "deliverablesData", "reqMasterData", "vocData", "defectData"],
    "tab-matrix": ["wbsData", "deliverablesData", "reqMasterData", "vocData", "defectData"],   // Phase 진척에 산출물 · VOC 구역도 있음
    "tab-gantt": ["wbsData"],
    "tab-wbs": ["wbsData"],
    "tab-req": ["reqMasterData"],
    "tab-voc": ["vocData"],
    "tab-defects": ["defectData"],
    "tab-deliverables": ["deliverablesData"],
    "tab-patch": ["patchData"],
    "tab-dep": ["dependencyData"],
    "tab-staffing": ["staffingData", "projectUsers"],
    "tab-weekly-report": ["weeklyReportsData"],
    "tab-meeting": ["meetingsData"],
    "tab-merge": ["wbsData", "deliverablesData", "reqMasterData", "vocData", "defectData", "subsystemsMeta", "projectConfig", "projectUsers"],
    "tab-notices": ["noticesData", "communicationsData"],
    "tab-master": ["projectConfig", "subsystemsMeta", "standardDeliverablesMeta", "projectUsers"],
    "tab-config": ["projectConfig", "theme", "processTypes"]
  },
  // 화면별 [새로고침]은 그 화면 자료 + 모든 화면이 함께 쓰는 설정 정보(서브시스템 · 멤버 선택 목록, 진척률 기준 · 가중치)도 다시 받음
  //  — 다른 사람이 바꾼 설정이 어느 화면에서 새로고침해도 반영되게. [저장] 범위는 TAB_KEYS 그대로 (다른 화면에서 설정을 저장하지 않게)
  SHARED_KEYS: ["projectConfig", "subsystemsMeta", "projectUsers"],
  refreshKeys(tabId) { const k = this.withActuals(this.TAB_KEYS[tabId]); return k ? k.concat(this.SHARED_KEYS.filter(x => k.indexOf(x) === -1)) : null; },

  // WBS 를 저장 · 새로고침할 때는 주별 실적도 함께 (지난 주에 등록한 값은 거기에 적힘)
  withActuals(keys) { return keys && keys.includes("wbsData") && !keys.includes("actualsData") ? keys.concat("actualsData") : keys; },

  backend() {
    return (DbConnector.isServerMode()) ? ServerBackend : LocalBackend;
  },

  whoAmI() {
    const u = Permission.user();
    return `${u.name || ""}(${u.empNo || ""})`;
  },

  // ---- 저장 ----
  async save(keys, opts = {}) {
    const r = await this._save(keys, opts);
    if (opts.notify && r && r.ok) WeekRegister.saved(r);   // 지난 주차 실적을 등록하던 중이면 다음 주차로
    return r;
  },
  async _save(keys, opts) {
    if (ProjectManager._switching) return { ok: false, switching: true };
    if (this._busy) { this._pendingSave = { keys, opts }; return { ok: false, busy: true }; }
    // 열기를 취소해 자료를 받지 않은 상태 — 빈 화면을 저장하면 저장본을 지우게 됨
    if (this._notLoaded) { showToast(I18N.t("⚠️ 프로젝트를 열지 않은 상태라 저장할 수 없습니다. 다시 로그인해 프로젝트를 여세요."), "warning"); return { ok: false, notLoaded: true }; }
    // 보관된 프로젝트는 관리자 외에는 읽기 전용
    if (ProjectContext.readOnly()) {
      if (opts.notify || !this._archivedNotified) showToast("📦 사용 중지(보관)된 프로젝트는 읽기 전용입니다. 변경 내용은 저장되지 않습니다.");
      this._archivedNotified = true;
      return { ok: false, archived: true };
    }
    // 작업자를 고르기 전에는 저장하지 않음 (화면 기본값 정리 등) — 작업자를 고른 뒤 저장
    if (!AuthManager.currentUser) return { ok: false, notPicked: true };
    const scopeKeys = this.withActuals(keys) || DataRegistry.KEYS;
    const drafts = opts.notify && await this._saveDrafts(scopeKeys);   // [저장] 단추: 작성 중인 주간보고 · 회의록도 함께
    Partition.touch();   // 저장은 늘 지금 값으로 비교
    // 등록자 · 최종 수정 표시 · 변경 이력 · 허용 칸 반영은 서버 역할(LocalBackend.save · Workgroup store.save)이 함
    const d = this.diff(scopeKeys);
    const blockedList = this.blockedSummary(d);
    const changes = this._changesOf(d);
    // [Workgroup] onlyParts: {key: Set(파티션)} — 체크인할 서브시스템만 저장
    if (opts.onlyParts) Object.keys(changes).forEach(k => {
      const only = opts.onlyParts[k];
      if (!only) return;
      Object.keys(changes[k].parts).forEach(p => { if (!only.has(p)) { delete changes[k].parts[p]; delete changes[k].base[p]; } });
      if (!Object.keys(changes[k].parts).length && !changes[k].patch) delete changes[k];
    });

    if (blockedList.length) {
      const reverted = this.revertBlocked(d);
      if (reverted > 0 || blockedList.length) {
        const own = SubsysList.label(Permission.ownSubsystem());
        showToast(`⛔ 저장 권한 없음: ${blockedList.join(" / ")} 변경은 저장되지 않고 원래 값으로 복원되었습니다. (담당: ${own})`);
      }
    }
    if (!Object.keys(changes).length) {
      if (blockedList.length) this.afterDataApplied(Object.keys(d), true);
      const failed = opts.notify && this.backend().retryWrites && await this._written(this.backend().retryWrites(), []);
      this._runPending();
      if (failed) return failed;
      if (opts.notify) showToast(I18N.t(drafts ? "💾 작성 중이던 내용을 저장했습니다." : "💾 저장할 변경 내용이 없습니다. (최신 상태)"));
      if (GridPaste.clearDirty) GridPaste.clearDirty();
      if (typeof ReportView !== "undefined") ReportView.noteSaved();
      this._afterSaveFile(opts);
      this.updateIndicators();
      return { ok: true, nothing: true, blocked: blockedList.length };
    }
    return this._commit(changes, !!opts.force, opts);
  },

  // 보낼 변경: 파티션(parts · base) + 허용 칸만 고치는 역할의 바뀐 칸(patch — 서버 역할이 저장본 행에 얹음)
  _changesOf(d) {
    const changes = {};
    Object.keys(d).forEach(k => {
      if (Object.keys(d[k].parts).length || d[k].patch) changes[k] = Object.assign({ parts: d[k].parts, base: d[k].base }, d[k].patch ? { patch: d[k].patch } : {});
    });
    return changes;
  },

  // [Standalone] 사람이 누른 저장이면 JSON 파일도 남김 (SaveFolder — Standalone 에만 있음)
  _afterSaveFile(opts) {
    if (!this.backend().files || !(opts.forceFile || opts.notify) || typeof SaveFolder === "undefined") return;
    SaveFolder.afterSave().catch(e => SaveFolder._warnFile("afterSave", e));
  },

  async _commit(changes, force, opts) {
    try { return await this._send(changes, force, opts); }
    finally { this._runPending(); }
  },
  // 저장하는 동안 다시 누른 저장 — 앞 저장이 어떻게 끝나든(성공 · 실패 · 합치기) 이어서 한 번 함
  _runPending() {
    const p = this._pendingSave;
    if (!p || this._busy) return;
    this._pendingSave = null;
    setTimeout(() => this.save(p.keys, p.opts), 50);
  },

  // 저장 · 새로고침을 기다리는 동안 화면에서 고친 내용 지키기 —
  //  _mark: 보내기(받기) 직전의 화면 값을 기억, _editsSince: 그 뒤 달라진 단위(파티션), _putBack: 받은 자료 위에 그 변경만 다시 얹음(행 단위, 저장 안 한 변경으로 남음)
  _mark(keys) {
    Partition.touch();
    return new Map(keys.map(k => [k, new Map([...Partition.split(k, DataRegistry.get(k))].map(([p, v]) => [p, { canon: Partition.canon(k, v), json: JSON.stringify(v) }]))]));
  },
  _editsSince(mark) {
    const el = document.activeElement;   // 아직 칸을 떠나지 않은 글자도 반영
    if (el instanceof HTMLElement && el.matches("input, textarea") && el.closest(".tab-pane, .rec-panel")) el.blur();
    Partition.touch();
    const out = {};
    mark.forEach((old, k) => {
      const now = Partition.split(k, DataRegistry.get(k));
      new Set([...old.keys(), ...now.keys()]).forEach(p => {
        const was = old.get(p), v = now.get(p);
        if (v && !Array.isArray(v) && !v._lite && was && /"_lite":true/.test(was.json || "")) return;   // 기다리는 사이 본문을 받은 것 — 고친 것이 아님
        if ((was && was.canon) === (now.has(p) ? Partition.canon(k, v) : undefined)) return;
        (out[k] = out[k] || {})[p] = { base: was && was.json !== undefined ? JSON.parse(was.json) : null, mine: v === undefined ? null : DataRegistry.clone(v) };
      });
    });
    return out;
  },
  _putBack(edits) {
    Object.keys(edits).forEach(k => {
      const latest = Partition.split(k, DataRegistry.get(k)), parts = {};
      Object.keys(edits[k]).forEach(p => {
        const e = edits[k][p], cur = latest.get(p);
        parts[p] = Array.isArray(e.mine) && Array.isArray(cur) ? RowMerge.merge(k, e.base, e.mine, cur).rows
          : e.mine && cur && !Array.isArray(e.mine) ? RowMerge.overlay(e.base, e.mine, cur) : e.mine;
      });
      DataRegistry.set(k, Partition.merge(k, DataRegistry.get(k), parts));
    });
  },

  async _send(changes, force, opts) {
    this._busy = true;
    const mark = this._mark(Object.keys(changes));
    this.setStatus("저장 중...", "busy");
    let res;
    try {
      res = await this.backend().save(changes, force, this.whoAmI(), opts);
    } finally {
      this._busy = false;
    }
    if (res.locked && typeof CheckoutLock === "object") {
      this.setStatus("저장 안 됨 (체크아웃)", "warn");
      return CheckoutLock.onBlocked(changes, res.locked, opts);
    }
    if (res.conflict) {
      // 먼저 행 단위로 자동 합치기 — 같은 행 · 같은 칸을 둘 다 바꾼 경우에만 고르게 함
      if (!opts._merged) { const m = await this._autoMerge(changes, res.conflicts, opts); if (m) return m; }
      this.setStatus("저장 충돌", "warn");
      return this.handleConflict(changes, res.conflicts, opts);
    }
    if (!res.ok) {
      this.setStatus("저장 실패", "error");
      showToast(`❌ 저장 실패: ${res.error || "알 수 없는 오류"}${res.network ? " — 서버 연결을 확인하세요. (변경 내용은 화면에 유지됩니다)" : ""}`);
      return res;
    }
    const savedKeys = Object.keys(res.data || {});
    BodyLoad.markSaved(changes);
    const late = this._editsSince(mark), hasLate = Object.keys(late).length > 0;
    DataRegistry.apply(res.data, savedKeys);
    if (hasLate) {
      this.setBaseline(savedKeys, res.revs);
      this._putBack(late);
      this.afterDataApplied(savedKeys, true);
    } else if (opts.noRender) { this.setBaseline(savedKeys, res.revs); this.updateIndicators(); }
    else this.afterDataApplied(savedKeys, false, res.revs);
    const failed = await this._written(res.written, Object.keys(changes), changes);
    if (failed) return failed;
    if (typeof CheckoutLock === "object" && CheckoutLock.active()) CheckoutLock.afterSave();
    if (res.blocked && res.blocked.length) {
      showToast(`⛔ 서버 권한 검증: ${res.blocked.join(", ")} 변경은 저장되지 않았습니다.`);
    }
    const cnt = Object.keys(changes).reduce((a, k) => a + Object.keys(changes[k].parts).length + Object.keys(changes[k].patch || {}).length, 0);
    if (res.rowRefused && res.rowRefused.length) {
      showToast(I18N.tf("⚠️ PL 이 바꾼 Task {n}건은 저장하지 않았습니다 (지움 · 옮김 · 하위 생김 · 담당 바뀜): {ids} — 최신 화면에서 다시 확인하세요", { n: res.rowRefused.length, ids: res.rowRefused.map(c => c.id).join(", ") }), "warning");
    }
    if (res.rowConflicts && res.rowConflicts.length) {
      showToast(I18N.tf("⚠️ 다른 사람이 먼저 고친 Task {n}건은 저장하지 않고 최신 값으로 바꿨습니다: {ids}", { n: res.rowConflicts.length, ids: res.rowConflicts.map(c => c.id).join(", ") }), "warning");
    }
    this.setStatus(`저장됨 (${DayUtil.clock()})`, "ok");
    if (GridPaste.clearDirty && !hasLate) GridPaste.clearDirty();
    this._afterSaveFile(opts);
    if (opts.notify) {
      const labels = Object.keys(changes).map(k => DataRegistry.DEFS[k].label).join(", ");
      showToast(`💾 저장 완료: ${labels} (${cnt}개 단위 변경 · ${this.backend().shortLabel})`);
    }
    if (opts.notify && changes.wbsData) this._warnDates(changes.wbsData.parts);
    if (hasLate) showToast(I18N.t("✏️ 저장하는 동안 고친 내용은 화면에 그대로 두었습니다 — [저장]을 한 번 더 누르면 기록됩니다."), "warning");
    return { ok: true, blocked: (res.blocked || []).length };   // blocked: 권한이 없어 저장하지 않은 건수 (이미 알림)
  },

  // 실제 종료일이 실제 시작일보다 빠른 Task — 저장은 하고 알림만 (진척률은 실적(%)으로 셈하므로 막지 않음)
  _warnDates(parts) {
    const bad = Object.values(parts).flatMap(rows => rows || []).filter(t => Metrics.datesReversed(t));
    if (bad.length) showToast(I18N.tf("⚠️ 실제 종료일이 실제 시작일보다 빠른 Task {n}건: {ids}", { n: bad.length, ids: bad.slice(0, 10).map(t => t.id).join(", ") }), "warning");
  },

  // 다른 사람이 먼저 저장한 서브시스템: 서버 최신본에 내가 바꾼 행만 다시 얹어 저장 (RowMerge) → 합친 결과 · 못 합치면 null
  //  행 하나가 한 단위인 자료(회의 · 공지 · 게시글)는 칸마다 · 그 안의 항목(Action Item · 안건 · 댓글)마다. 단위를 통째로 지운 경우는 기존 창으로
  async _autoMerge(changes, conflicts, opts) {
    const keys = [...new Set(conflicts.map(c => c.key))];
    if (!keys.every(k => RowMerge.can(k))) return null;
    const res = await this.backend().load(keys);
    if (!res.ok) return null;
    if (Array.isArray(res.data.wbsData)) WbsRef.take(res.data);
    if (!(await BodyLoad.forMerge(keys, res.data))) return null;   // 본문을 따로 받는 자료(회의)
    const plan = {};
    for (const c of conflicts) {
      const mine = (changes[c.key] || {}).parts ? changes[c.key].parts[c.part] : undefined, now = Partition.split(c.key, res.data[c.key]).get(c.part);
      const base = (this.baselineVal[c.key] || new Map()).get(c.part), rows = DataRegistry.DEFS[c.key].part === "system";
      if (rows ? !Array.isArray(mine) : !(mine && base && now)) return null;   // 한쪽이 지웠거나 같은 ID 를 따로 만든 것은 고르게 함
      const m = rows ? RowMerge.merge(c.key, base || [], mine, now || []) : RowMerge.mergeRow(c.key, base, mine, now);
      if (m.clashes.length) return null;
      (plan[c.key] = plan[c.key] || {})[c.part] = rows ? m.rows : m.row;
    }
    keys.forEach(k => {
      // 화면 = 합친 단위 + 내가 고치던 다른 단위(서버와 같은 버전) + 그 밖은 서버 최신, 기준본 = 서버 최신
      const oldCanon = this.baseline[k] || new Map(), cur = Partition.split(k, DataRegistry.get(k)), keep = Object.assign({}, plan[k]);
      cur.forEach((v, p) => { if (!(p in keep) && oldCanon.get(p) !== Partition.canon(k, v)) keep[p] = v; });
      oldCanon.forEach((v, p) => { if (!(p in keep) && !cur.has(p)) keep[p] = null; });   // 내가 지운 단위 (다른 회의 …)는 지운 채로
      DataRegistry.set(k, res.data[k]);
      this.setBaseline([k], res.revs);
      DataRegistry.set(k, Partition.merge(k, DataRegistry.get(k), keep));
    });
    this.afterDataApplied(keys, true);
    const r = await this.save(Object.keys(changes), Object.assign({}, opts, { _merged: true, notify: false }));
    if (r && r.ok) showToast(I18N.tf("🔀 다른 사람이 먼저 저장한 {n}개 단위와 행 단위로 합쳐 저장했습니다.", { n: conflicts.length }));
    return r;
  },

  // 다른 작업자가 먼저 저장한 데이터가 있을 때: 덮어쓰기 / 무시하기 / 취소
  handleConflict(changes, conflicts, opts) {
    return new Promise(resolve => {
      const lines = conflicts.map(c => {
        const def = DataRegistry.DEFS[c.key] || { label: c.key };
        const part = c.part && c.part !== Partition.WHOLE ? ` [${c.part}]` : "";
        return `• ${def.label}${part} — ${c.by || "다른 멤버"} ${c.at ? "(" + c.at + ")" : ""}`;
      });
      SyncUI.openConflictModal(lines, async choice => {
        if (choice === "overwrite") {
          resolve(await this._commit(changes, true, opts));
        } else if (choice === "ignore") {
          // 충돌 단위는 다른 작업자 저장본을 받아오고, 충돌이 없는 내 변경만 저장
          const conflictSet = new Set(conflicts.map(c => c.key + "\u0000" + c.part));
          const remaining = {};
          Object.keys(changes).forEach(k => {
            const parts = {};
            const base = {};
            Object.keys(changes[k].parts).forEach(p => {
              if (!conflictSet.has(k + "\u0000" + p)) { parts[p] = changes[k].parts[p]; base[p] = changes[k].base[p]; }
            });
            // 허용 칸만 고치는 변경(patch — 멤버 실적)은 행 단위라 충돌 단위에 들지 않음 → 그대로 보냄
            if (Object.keys(parts).length || changes[k].patch) remaining[k] = Object.assign({ parts, base }, changes[k].patch ? { patch: changes[k].patch } : {});
          });
          const conflictKeys = [...new Set(conflicts.map(c => c.key))];
          await this.reloadParts(conflictKeys, conflictSet);
          if (Object.keys(remaining).length) resolve(await this._commit(remaining, false, opts));
          else { showToast("↩️ 내 변경을 무시하고 다른 멤버가 저장한 최신 데이터를 불러왔습니다."); resolve({ ok: true }); }
        } else {
          this.setStatus("저장 취소 (미저장 변경 유지)", "warn");
          resolve({ ok: false, cancelled: true });
        }
      });
    });
  },

  // 충돌 파티션만 서버 최신본으로 교체 (나머지 내 변경은 유지)
  async reloadParts(keys, conflictSet) {
    const res = await this.backend().load(keys);
    if (!res.ok) { showToast("❌ 최신 데이터 조회 실패: " + (res.error || "")); return; }
    if (Array.isArray(res.data.wbsData)) WbsRef.take(res.data);   // 다른 서브시스템 요약(_ref)은 표에 넣지 않음
    keys.forEach(k => {
      const serverVal = res.data[k];
      const serverParts = Partition.split(k, serverVal);
      const replace = {};
      conflictSet.forEach(entry => {
        const [ck, p] = entry.split("\u0000");
        if (ck !== k) return;
        replace[p] = serverParts.has(p) ? serverParts.get(p) : null;
      });
      const merged = DataRegistry.DEFS[k].part ? Partition.merge(k, DataRegistry.get(k), replace) : serverVal;
      // 기준본은 서버 최신본으로, 화면값은 충돌 단위만 교체
      DataRegistry.set(k, serverVal);
      this.setBaseline([k], res.revs);
      DataRegistry.set(k, merged);
    });
    this.afterDataApplied(keys, true);
  },

  // ---- 새로고침 ----
  // 화면 설정(기준일 · 테마)과 처음 열 때의 기본값 정리는 묻지 않고 바로 기록 (Standalone — 작업 자료는 [저장]을 눌러야 기록)
  // opts.noRender: 화면이 이미 그 값으로 그려져 있을 때(테마) — 저장 뒤 화면을 다시 그리지 않음 (큰 WBS 에서 1초 넘게 걸림)
  // 프로그램이 한 자료 변환(Migrate.pending)을 조용히 기록 — 변환이 기준본보다 먼저 돌면 「바뀜」으로 보이지 않아
  //  열 때마다 다시 변환하고 전체를 비교했음(대형 2초) → 그 묶음만 바뀐 것으로 표시해 그 묶음만 저장
  async saveMigrated() {
    const keys = [...Migrate.pending];
    if (!keys.length || !this.backend().quietSave || this._notLoaded || !AuthManager.currentUser) return;
    Migrate.pending.clear();
    this.ensureBaseline();
    this._markUnsaved(keys);
    const r = await this.save(keys, { notify: false });
    if (!r || !r.ok) keys.forEach(k => Migrate.pending.add(k));
  },
  // 묶음(또는 그 파티션만)을 「저장 안 한 변경」으로 — 화면에서 고친 것이 없어도 다음 저장이 다시 씀
  _markUnsaved(keys, changes) {
    keys.forEach(k => {
      const b = this._base[k], ch = changes && changes[k];
      if (b) (ch ? Object.keys(ch.parts || {}).concat(Object.keys(ch.patch || {})) : [...b.keys()]).forEach(p => b.set(p, "\u0000unsaved"));
    });
  },
  // 저장소에 실제로 쓰였는지 기다림 — 못 썼으면 저장 안 한 상태로 되돌려 [저장]을 다시 누를 수 있게 (이유 알림은 저장소가)
  async _written(done, keys, changes) {
    if (!done) return null;
    this._busy = true;
    let ok = false;
    try { ok = await done; } finally { this._busy = false; }
    if (ok) return null;
    this._markUnsaved(keys, changes);
    this.updateIndicators();
    this.setStatus("저장 실패", "error");
    return { ok: false, error: I18N.t("브라우저 저장소에 쓰지 못했습니다") };
  },
  async saveSettingsQuiet(opts = {}) {
    if (!this.backend().quietSave || this._busy || this._suspendAuto) return;
    if (!AuthManager.currentUser) return;
    if (this.isDirty(["projectConfig"])) await this.save(["projectConfig"], { notify: false, noRender: !!opts.noRender });
  },
  // [저장]을 누르면 작성 중인 주간보고 · 회의록 초안도 저장 (그대로 두면 화면을 옮길 때마다 "미저장"을 물음)
  //  실패해도 이어서 다른 자료는 저장 (초안은 화면에 남음). → 저장한 초안이 있는가
  async _saveDrafts(scopeKeys) {
    const W = WeeklyReportManager, has = k => scopeKeys.indexOf(k) !== -1, bad = e => console.warn("[SyncManager] draft save failed", e);
    const wr = has("weeklyReportsData") && W.currentWeekReport && W.isDirty() && await W.completeReport(false).catch(bad);
    return (has("meetingsData") && MeetingManager.isDraftDirty() && await MeetingManager.completeMinutes(false, false).catch(bad)) || wr;
  },
  // 새로고침 때 화면에서 고른 조건(필터 · 검색어)은 그대로 둠: 다시 그린 뒤 같은 값으로 되돌림
  _captureUiState() {
    const out = [];
    document.querySelectorAll(".tab-pane select[id], .tab-pane input[id]").forEach(el => {
      if (!/filter|search|select|view|sort|level|range|month|week/i.test(el.id) || /^cfg|^pm|^reg|^modal|^new/i.test(el.id)) return;
      if (el.type === "file" || el.type === "password") return;
      out.push([el.id, el.type === "checkbox" ? el.checked : el.value]);
    });
    return out;
  },
  _restoreUiState(saved) {
    const changed = [];
    saved.forEach(([id, v]) => {
      const el = document.getElementById(id);
      if (!el) return;
      if (el.type === "checkbox") { if (el.checked !== v) { el.checked = v; changed.push(el); } return; }
      if (el.value === v) return;
      if (el.tagName === "SELECT" && !Array.prototype.some.call(el.options, o => o.value === v)) return;
      el.value = v; changed.push(el);
    });
    this._suspendAuto = true;
    try { changed.forEach(el => el.dispatchEvent(new Event(el.tagName === "SELECT" || el.type === "checkbox" ? "change" : "keyup", { bubbles: true }))); }
    finally { this._suspendAuto = false; }
  },

  async refresh(keys, opts = {}) {
    const scopeKeys = this.withActuals(keys) || DataRegistry.KEYS;
    if (!opts.skipConfirm && this.isDirty(scopeKeys)) {
      const choice = await SyncUI.ask(
        "🔄 새로고침 확인",
        `저장하지 않은 변경 ${this.dirtyCount(scopeKeys)}건이 있습니다.\n새로고침하면 마지막으로 저장된 자료로 화면이 바뀝니다 (저장하지 않은 변경은 사라짐).`,
        [
          { id: "save", label: "💾 저장 후 새로고침", cls: "btn-primary" },
          { id: "discard", label: "↩️ 변경 버리고 새로고침", cls: "btn-danger" },
          { id: "cancel", label: "취소", cls: "btn-secondary" }
        ]
      );
      if (choice === "cancel") return { ok: false, cancelled: true };
      if (choice === "save") {
        const r = await this.save(scopeKeys, { notify: false });
        if (!r.ok && !r.nothing) return r;
      }
    }
    this.setStatus("불러오는 중...", "busy");
    const mark = this._mark(scopeKeys);
    // [SimpleL] 전체 새로고침 = 폴더의 원본 파일이 더 새로우면 그것부터 읽음 (SaveFolder)
    if (!keys && this.backend().files && typeof SaveFolder !== "undefined") {
      try { await SaveFolder.loadOriginal(); } catch (e) { SaveFolder._warnFile("original", e); }
    }
    const res = await this.backend().load(scopeKeys);
    if (!res.ok) {
      this.setStatus("조회 실패", "error");
      if (!opts.silent) showToast("❌ 데이터 새로고침 실패: " + (res.error || ""));
      return res;
    }
    const loadedKeys = scopeKeys.filter(k => k in res.data);
    const uiState = this._captureUiState(), late = this._editsSince(mark);
    DataRegistry.apply(res.data, loadedKeys);
    if (!keys) this._notLoaded = false;
    if (Object.keys(late).length) {
      this.setBaseline(loadedKeys, res.revs);
      this._putBack(late);
      this.afterDataApplied(loadedKeys, true);
    } else this.afterDataApplied(loadedKeys, false, res.revs, !keys);
    this._restoreUiState(uiState);
    // [전체 새로고침]은 프로젝트 목록(머리줄 선택 상자 · 프로젝트 관리 표)도 다시 받음 — 다른 사람이 추가 · 삭제한 프로젝트
    if (!keys) {
      try { if (projectConfig && projectConfig.projectName && ProjectManager.syncLocalName) ProjectManager.syncLocalName(projectConfig.projectName); if (AuthManager.syncCurrentUserFromStore) AuthManager.syncCurrentUserFromStore(); await ProjectManager.refreshList(); ProjectManager.renderSelector(); ProjectManager.renderList(); }
      catch (e) { console.warn("[SyncManager] project list refresh failed", e); }
    }
    this.setStatus(`최신 (${DayUtil.clock()})`, "ok");
    if (!opts.silent) {
      const where = keys ? loadedKeys.map(k => DataRegistry.DEFS[k].label).join(", ") : "전체 데이터";
      showToast(`🔄 새로고침 완료: ${where} — ${this.backend().shortLabel} 최신 저장본 기준으로 진척률을 재계산했습니다.`);
    }
    return { ok: true };
  },

  // 데이터 적용 후 공통 처리: 재계산 → 기준본 갱신 → 화면 재렌더
  afterDataApplied(keys, keepBaseline, revs, deferBase) {
    if (Array.isArray(wbsData)) {
      WBSEngine.sortAndAutoNumber(wbsData); PatchList.relink();   // 패치의 원본(요구사항 · VOC · 결함) 번호도 따라감
      WBSEngine.markLeafNodes(wbsData);
      WeekView.sync();
      WBSEngine.calculatePlanProgress(wbsData, projectConfig.reportDate);
      WBSEngine.rollup(wbsData);
      Who.reset(); Who.toIds();   // 사람 칸 → 멤버 ID (예전 자료의 이름 포함, 기준본에 포함)
      WBSEngine.fillPhaseKeys(wbsData);   // L2 ↔ 표준 단계 연결
      if (Array.isArray(deliverablesData)) WBSEngine.fillDelivPhases(deliverablesData);   // 산출물 단계 = 그 유형의 표준 단계 — 비어 있으면 확실한 추천으로 (기준본에 포함, phase-map.js)
      if (Array.isArray(vocData)) WBSEngine.fillVocStages(vocData);   // VOC 단계 자동 (기준본에 포함)
    }
    if (!keepBaseline) this.setBaseline(keys, revs, deferBase);
    this._suspendAuto = true;
    try {
      populateConfigInputsFromState();
      const rEl = document.getElementById("globalReportDate");
      if (rEl && projectConfig.reportDate) rEl.value = projectConfig.reportDate;
      MasterSyncEngine.syncAll(false, "data-applied");
      HomeScreenManager.render();
      if (keys.includes("meetingsData")) MeetingManager.onDataReloaded();
      if (keys.includes("weeklyReportsData")) WeeklyReportManager.onDataReloaded();
    } finally {
      this._suspendAuto = false;
    }
    if (!keepBaseline && GridPaste.clearDirty) GridPaste.clearDirty();
    if (this._pendingBase) this._baseTick(); else this.updateIndicators();
  },

  // 최초 로드 (앱 시작 / 작업자 선택 직후)
  async initialLoad() {
    const be = this.backend();
    if (be === LocalBackend) {
      if (!LocalBackend.hasData() && !ProjectContext.isDefault()) {
        // 지워졌거나 없는 프로젝트 → 기본 프로젝트로
        ProjectContext.set(ProjectContext.DEFAULT);
      }
      if (!LocalBackend.hasData()) {
        if (InitialDataLoader.apply()) {
          const revs = LocalBackend.replaceAll(DataRegistry.collect());
          this.afterDataApplied(DataRegistry.KEYS, false, revs);
          showToast("🚀 처음 실행: 이 브라우저에 빈 프로젝트를 준비했습니다. (관리자: admin)");
          return { ok: true, initial: true };
        }
      }
    }
    const res = await this._openProject(be);
    if (res.cancelled) return res;
    if (!res.ok) {
      showToast("⚠️ 저장소 조회 실패: " + (res.error || "") + " — 화면의 현재 데이터로 동작합니다.");
      this.setBaseline(DataRegistry.KEYS, {});
      return res;
    }
    if (typeof CheckoutLock === "object" && CheckoutLock.restoreHeld) CheckoutLock.restoreHeld();   // [Workgroup] 체크아웃 중 보류한 변경 다시 올림
    return { ok: true };
  },

  // 프로젝트 열기 (두 판 같은 단계): 자료 읽기 → 펼치기 · 계산 → (첫 화면 뒤) 비교 기준본. 진행 상자(FolderTask)에 단계를 보임
  //  - [취소]는 자료를 받는 동안만 (Workgroup 서버 응답 대기). 받은 뒤의 계산은 되돌릴 수 없는 단계라 막음.
  //    SimpleL 은 브라우저 저장소를 이미 열어 둔 상태라 읽기가 바로 끝남 → 처음부터 막음 (오래 걸리는 저장소 열기는 AppBoot.openStore)
  //  - 취소하면 자료를 받지 않은 상태(_notLoaded) — 저장을 막고, 로그인 화면으로 돌아감 (AppBoot.afterLogin)
  async _openProject(be) {
    const local = be === LocalBackend;
    const work = async t => {
      if (local) t.lock();
      t.step(local ? I18N.t("프로젝트 자료를 읽는 중") : I18N.t("서버에서 프로젝트 자료를 받는 중"), 1, 3);
      const res = await t.wait(be.load(null));
      if (!res.ok) return res;
      t.step(I18N.t("진척률을 계산하고 화면을 준비하는 중"), 2, 3);
      await t.wait(new Promise(ok => requestAnimationFrame(() => setTimeout(ok, 0))));   // 단계 글이 먼저 보이게
      t.lock();
      DataRegistry.apply(res.data);
      this.afterDataApplied(DataRegistry.KEYS, false, res.revs, true);
      return { ok: true };
    };
    const noBox = { lock() {}, step() {}, wait: p => p };
    const r = FolderTask.busy() ? await work(noBox) : await FolderTask.run(I18N.t("📂 프로젝트를 여는 중"), work, {
      stallText: local ? I18N.t("⚠️ 응답이 없습니다 — 자료가 크면 시간이 더 걸릴 수 있습니다.")
        : I18N.t("⚠️ 서버가 응답하지 않습니다 — 네트워크 · 서버 상태를 확인하세요. [취소]하면 로그인 화면으로 돌아갑니다."),
      cancelText: I18N.t("⏹ 프로젝트 열기를 취소했습니다. 다른 프로젝트를 고르거나 다시 로그인하세요.")
    });
    this._notLoaded = !r;
    if (r && r.ok) this._loadedAs = String(Permission.user().empNo || "");
    // 다른 프로젝트 자료는 첫 화면을 그린 뒤에 읽어 둠 (시작 때는 지금 프로젝트만 — AppStore.loadLazy)
    setTimeout(() => AppStore.loadLazy(), 1500);
    return r || { ok: false, cancelled: true };
  },
  // 로그인한 뒤 프로젝트 자료를 (다시) 받아야 하는가 — 아직 안 받음 · 열기를 취소함 ·
  //  보는 범위를 거르는 판(권한 표 editions.viewScope)인데 로그인 전 다른 사람 기준으로 받았음
  needsLoad() {
    if (this._notLoaded || this._loadedAs === undefined) return true;
    return !!Edition.get("viewScope") && this._loadedAs !== String(Permission.user().empNo || "");
  },

  // 데이터 일괄 교체(샘플 복원/초기화/백업 복원) 후 저장
  async replaceAllAndSave(notifyText) {
    if (this.backend().inBrowser) {   // 이 브라우저의 자료를 통째로 바꿈 (서버는 덮어쓰기 저장 — 관리자 · PM)
      const revs = LocalBackend.replaceAll(DataRegistry.collect());
      this.afterDataApplied(DataRegistry.KEYS, false, revs);
      const failed = await this._written(AppStore.flush(), DataRegistry.KEYS);
      if (failed) return failed;
      this._afterSaveFile({ forceFile: true });   // [SimpleL] 복원 · 초기화 · 가져오기도 작업 폴더의 원본 파일에
      if (notifyText) showToast(notifyText);
      return { ok: true };
    }
    // 서버 모드: 변경분 저장(덮어쓰기) — 관리자 권한 필요
    this.afterDataApplied(DataRegistry.KEYS, true);
    const r = await this.save(null, { notify: false, force: true, lockBypass: true });  // [Workgroup] 복원 · 초기화 (서버가 관리자 · PM 만 허용)
    if (r.ok && notifyText) showToast(notifyText);
    return r;
  },

  // ---- persistChanges() 진입점 (자동저장 없음 — 두 판 모두 [저장]을 눌러야 기록) ----
  onDataChanged() {
    Partition.touch();   // 자료가 바뀜 → 「저장 안 한 변경」 비교 글을 새로
    this.updateIndicators();
  },

  // ---- 표시 ----
  setStatus(text, kind) {
    const el = document.getElementById("storageStatusText");
    const box = document.getElementById("storageStatusBox");
    if (el) el.innerText = text;
    if (box) {
      box.title = text;
      box.setAttribute("data-kind", kind || "");
      if (kind === "ok") { box.classList.add("saved"); setTimeout(() => box.classList.remove("saved"), 1500); }
    }
  },

  updateIndicators() {
    if (this._indTimer) return;
    this._indTimer = setTimeout(() => {
      this._indTimer = null;
      SyncUI.refreshIndicators();
    }, 120);
  }
};

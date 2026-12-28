// =============================================================================
// Workgroup 판 브라우저 저장소 — 자료는 서버 DB 에 있고, 브라우저에는 화면 설정 정도만 남긴다.
// Standalone 판의 AppStore(IndexedDB)와 같은 이름 · 같은 쓰는 법을 localStorage 로 제공한다
// (공통 화면 코드가 AppStore 를 그대로 쓸 수 있게).
// =============================================================================
var AppStore = {
  ready() { return Promise.resolve(); },
  getItem(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
  // 못 쓰면 false + 알림 (quiet: 부른 쪽이 줄여서 다시 씀)
  setItem(k, v, quiet) {
    try { localStorage.setItem(k, v); return true; } catch (e) {
      console.error("[AppStore] write failed", k, e);
      if (!quiet) showToast(I18N.t("⚠️ 이 브라우저의 저장 공간이 부족해 화면 설정 · 복원 지점을 남기지 못했습니다. (서버 자료와는 관계없음)"), "warning");
      return false;
    }
  },
  removeItem(k) { try { localStorage.removeItem(k); } catch (e) {} },
  key(i) { try { return localStorage.key(i); } catch (e) { return null; } },
  get length() { try { return localStorage.length; } catch (e) { return 0; } },
  keys() { const out = []; try { for (let i = 0; i < localStorage.length; i++) out.push(localStorage.key(i)); } catch (e) {} return out; },
  flush() { return Promise.resolve(true); },
  loadLazy() { return Promise.resolve(); },
  setMany(puts, dels) { Object.keys(puts || {}).forEach(k => this.setItem(k, puts[k])); (dels || []).forEach(k => this.removeItem(k)); },
  reload() { location.reload(); },
  usageBytes() { let n = 0; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); n += (k.length + (localStorage.getItem(k) || "").length) * 2; } } catch (e) {} return n; }
};
window.AppStore = AppStore;

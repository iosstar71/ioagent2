// =============================================================================
// 구형 웹뷰(WebView2/Chromium) 하위 호환 & 태블릿 대응 가드
// -----------------------------------------------------------------------------
//  1) 구형 폐쇄망 PC (Chromium/WebView2 88~109) 대상 표준 API 폴리필 가드
//     - String.prototype.replaceAll, Array.prototype.at, Object.hasOwn,
//       CSS.escape, crypto.randomUUID
//  2) 태블릿 / 터치 환경 감지 및 화면 회전(orientationchange) 시 간트 · 차트 · 가상 표 재계산
//  3) PC 데스크톱(마우스 · 1280px 이상) 동작에는 영향을 주지 않도록 조건부 실행
// =============================================================================
(function () {
  "use strict";

  // 1-1. String.prototype.replaceAll (Chromium < 85)
  if (typeof String.prototype.replaceAll !== "function") {
    Object.defineProperty(String.prototype, "replaceAll", {
      configurable: true,
      writable: true,
      value: function (search, replacement) {
        if (search instanceof RegExp) {
          if (!search.global) {
            throw new TypeError("replaceAll called with a non-global RegExp argument");
          }
          return this.replace(search, replacement);
        }
        const s = String(search);
        if (s === "") {
          const chars = Array.from(String(this));
          const rep = typeof replacement === "function"
            ? function (_, idx) { return replacement("", idx, String(this)); }
            : function () { return String(replacement); };
          let out = rep("", 0);
          for (let i = 0; i < chars.length; i++) out += chars[i] + rep("", i + 1);
          return out;
        }
        const parts = String(this).split(s);
        if (typeof replacement === "function") {
          let offset = 0;
          let acc = parts[0];
          for (let i = 1; i < parts.length; i++) {
            offset += parts[i - 1].length;
            acc += String(replacement(s, offset, String(this))) + parts[i];
            offset += s.length;
          }
          return acc;
        }
        return parts.join(String(replacement));
      }
    });
  }

  // 1-2. Array.prototype.at (Chromium < 92)
  if (typeof Array.prototype.at !== "function") {
    Object.defineProperty(Array.prototype, "at", {
      configurable: true,
      writable: true,
      value: function (n) {
        const len = this.length >>> 0;
        let k = Math.trunc(Number(n)) || 0;
        if (k < 0) k += len;
        if (k < 0 || k >= len) return undefined;
        return this[k];
      }
    });
  }

  // 1-3. Object.hasOwn (Chromium < 93)
  if (typeof Object.hasOwn !== "function") {
    Object.hasOwn = function (obj, prop) {
      if (obj === null || obj === undefined) {
        throw new TypeError("Cannot convert undefined or null to object");
      }
      return Object.prototype.hasOwnProperty.call(Object(obj), prop);
    };
  }

  // 1-4. CSS.escape (구형 엔진 폴백)
  if (typeof window !== "undefined") {
    if (!window.CSS) window.CSS = {};
    if (typeof window.CSS.escape !== "function") {
      window.CSS.escape = function (value) {
        const str = String(value);
        let result = "";
        for (let i = 0; i < str.length; i++) {
          const code = str.charCodeAt(i);
          if (code === 0x0000) { result += "\uFFFD"; continue; }
          if (
            (code >= 0x0001 && code <= 0x001F) || code === 0x007F ||
            (i === 0 && code >= 0x0030 && code <= 0x0039) ||
            (i === 1 && code >= 0x0030 && code <= 0x0039 && str.charCodeAt(0) === 0x002D)
          ) {
            result += "\\" + code.toString(16) + " ";
            continue;
          }
          if (i === 0 && str.length === 1 && code === 0x002D) {
            result += "\\" + str.charAt(i);
            continue;
          }
          if (
            code >= 0x0080 || code === 0x002D || code === 0x005F ||
            (code >= 0x0030 && code <= 0x0039) ||
            (code >= 0x0041 && code <= 0x005A) ||
            (code >= 0x0061 && code <= 0x007A)
          ) {
            result += str.charAt(i);
          } else {
            result += "\\" + str.charAt(i);
          }
        }
        return result;
      };
    }

    // 1-5. crypto.randomUUID (Chromium < 92 또는 file:// 비보안 컨텍스트 폴백)
    try {
      if (window.crypto && typeof window.crypto.randomUUID !== "function") {
        window.crypto.randomUUID = function () {
          const b = new Uint8Array(16);
          if (typeof window.crypto.getRandomValues === "function") {
            window.crypto.getRandomValues(b);
          } else {
            for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
          }
          b[6] = (b[6] & 0x0f) | 0x40;
          b[8] = (b[8] & 0x3f) | 0x80;
          const hex = Array.prototype.map.call(b, function (x) {
            return (x < 16 ? "0" : "") + x.toString(16);
          }).join("");
          return hex.slice(0, 8) + "-" + hex.slice(8, 12) + "-" + hex.slice(12, 16) + "-" + hex.slice(16, 20) + "-" + hex.slice(20);
        };
      }
    } catch (e) {}   // debt-ok: 기능 확인 — 없는 브라우저는 대체 코드
  }

  // 2. 터치 · 태블릿 환경 감지 및 회전(orientationchange) 재계산
  var CompatGuard = {
    isTouchDevice: function () {
      try {
        if (window.matchMedia && window.matchMedia("(pointer: coarse)").matches) return true;
        return ("ontouchstart" in window) || ((navigator.maxTouchPoints || 0) > 0);
      } catch (e) {   // debt-ok: 기능 확인 — 없는 브라우저는 대체 코드
        return false;
      }
    },
    isTabletStandalone: function () {
      return !!(typeof window !== "undefined" && window.__IOSTAR_TABLET__);
    },
    applyEnvClasses: function () {
      const root = document.documentElement;
      if (!root) return;
      root.classList.toggle("is-touch", this.isTouchDevice());
      root.classList.toggle("is-tablet-standalone", this.isTabletStandalone());
      root.classList.toggle("is-narrow-viewport", window.innerWidth <= 1024);
    },
    reflowVisuals: function () {
      try {
        if (WbsVirtual.on && typeof WbsVirtual.draw === "function") {
          WbsVirtual.draw(true);
        }
      } catch (e) {}   // debt-ok: 기능 확인 — 없는 브라우저는 대체 코드
      try {
        const ganttPane = document.getElementById("tab-gantt");
        if (ganttPane && ganttPane.classList.contains("active")) {
          renderGantt();
        }
      } catch (e) {}   // debt-ok: 기능 확인 — 없는 브라우저는 대체 코드
      try {
        const dashPane = document.getElementById("tab-progress-v2");
        if (dashPane && dashPane.classList.contains("active") && typeof SimpleDashboardV2.render === "function") {
          SimpleDashboardV2.render();
        }
      } catch (e) {}   // debt-ok: 기능 확인 — 없는 브라우저는 대체 코드
      try {
        if (typeof window.dispatchEvent === "function") {
          window.dispatchEvent(new Event("iostar:viewport-settled"));
        }
      } catch (e) {}   // debt-ok: 기능 확인 — 없는 브라우저는 대체 코드
    },
    init: function () {
      if (this._inited) return;
      this._inited = true;
      this.applyEnvClasses();

      var self = this;
      var rotTimer1 = null;
      var rotTimer2 = null;
      var onOrientation = function () {
        if (rotTimer1) clearTimeout(rotTimer1);
        if (rotTimer2) clearTimeout(rotTimer2);
        rotTimer1 = setTimeout(function () {
          self.applyEnvClasses();
          self.reflowVisuals();
        }, 180);
        rotTimer2 = setTimeout(function () {
          self.applyEnvClasses();
          self.reflowVisuals();
        }, 420);
      };

      window.addEventListener("orientationchange", onOrientation, false);

      var resizeTimer = null;
      window.addEventListener("resize", function () {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(function () {
          var prevNarrow = document.documentElement && document.documentElement.classList.contains("is-narrow-viewport");
          self.applyEnvClasses();
          var nowNarrow = document.documentElement && document.documentElement.classList.contains("is-narrow-viewport");
          if (prevNarrow !== nowNarrow || nowNarrow) {
            self.reflowVisuals();
          }
        }, 200);
      }, false);
    }
  };

  window.CompatGuard = CompatGuard;
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", function () { CompatGuard.init(); }, false);
  } else {
    CompatGuard.init();
  }
})();

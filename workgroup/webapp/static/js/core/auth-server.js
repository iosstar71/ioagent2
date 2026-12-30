// =============================================================================
// [Workgroup] 서버 판만의 로그인 기능 — 회사 공통 로그인(SSO) · 신규 멤버 등록 · 암호 스스로 초기화
//  공통 AuthManager 에 없는 이름만 더함 (덮어쓰지 않음). 화면은 index.html 의 Workgroup 부분(가입 창 · SSO 단추)
//  공통 멤버 선택 화면(openLogin)이 있으면 부름: _applySso · selfResetAllowed
// =============================================================================
Object.assign(AuthManager, {
  // ---------------------------------------------------------------------------
  // 회사 공통 로그인 (app.ini [sso] — 서버 server/sso.py). 누구인지는 회사 로그인, 권한은 이 프로그램 안에서
  // ---------------------------------------------------------------------------
  _sso() { return (APP_CONFIG.sso && APP_CONFIG.sso.enabled) ? APP_CONFIG.sso : null; },
  // 멤버 선택 화면: 회사 로그인이면 멤버 ID · 암호 · 가입 대신 [회사 계정으로 시작] (관리자 비상 로그인은 설정에 따라)
  _applySso() {
    const c = this._sso(), pane = document.getElementById("loginFormPane"), row = document.getElementById("ssoLoginRow");
    if (!pane || !row) return;
    const on = !!c && !this._ssoLocal;
    pane.classList.toggle("sso-on", on);
    const reg = document.getElementById("registerLinkRow");   // 가입 · 암호 변경 · 초기화는 회사 계정에서 (openLogin 이 display 를 직접 정함)
    if (reg && c) reg.style.display = on || c.localLogin !== "all" ? "none" : "block";
    row.hidden = !c;
    if (!c) return;
    if (c.tokenQuery) this._ssoToken(c);   // 주소의 토큰은 화면을 열자마자 읽어 두고 주소창에서 지움
    const btn = document.getElementById("btnSsoLogin"), portal = document.getElementById("lnkSsoPortal"), local = document.getElementById("lnkLocalLogin");
    btn.hidden = !on;
    local.hidden = !on || c.localLogin === "off";
    portal.hidden = !c.loginUrl;
    if (c.loginUrl) portal.href = c.loginUrl;
    if (on) this._setText("lockModalDesc", "프로젝트를 고른 뒤 [회사 계정으로 시작]을 누르세요. 회사 로그인으로 누구인지 확인하고, 권한은 이 프로그램에 등록된 대로 적용됩니다.", true);
  },
  // 멤버 ID · 암호는 맞는데 들어갈 프로젝트가 없을 때: 서버가 알려 준 「내가 볼 수 있는 보관 프로젝트」를 고르기 목록에 더함 → 안내 글 (없으면 "")
  //  로그인 전 목록에는 보관 프로젝트 이름을 보이지 않으므로 본인 확인 뒤에만
  _offerArchived(res) {
    const list = res.archived || [], sel = document.getElementById("inputLoginProject");
    if (!list.length || !sel) return "";
    sel.querySelectorAll("optgroup").forEach(g => g.remove());
    sel.insertAdjacentHTML("beforeend", `<optgroup label="${escapeAttr(I18N.t("보관 프로젝트 (보기 전용)"))}">${list.map(p => `<option value="${escapeAttr(p.id)}" data-i18n-skip>${escapeHtml(p.name)}</option>`).join("")}</optgroup>`);
    sel.value = list[0].id;
    return I18N.tf("보관 프로젝트 {n}개를 보기 전용으로 열 수 있습니다. 위 프로젝트를 확인하고 한 번 더 누르세요.", { n: list.length });
  },
  showLocalLogin() {
    this._ssoLocal = true;
    this._applySso();
    const emp = document.getElementById("inputSecurityEmpNo");
    if (emp) emp.focus();
  },
  // 플랫폼이 브라우저에 준 토큰 (주소 ?항목= · 브라우저 저장소). 쿠키 · 머리로 오는 토큰은 서버가 직접 읽음
  _ssoToken(c) {
    let tok = "";
    if (c.tokenQuery) {
      const u = new URL(window.location.href);
      tok = u.searchParams.get(c.tokenQuery) || "";
      if (tok) { this._ssoCached = tok; u.searchParams.delete(c.tokenQuery); history.replaceState(null, "", u.pathname + u.search + u.hash); }   // 주소창 · 방문 기록에 토큰을 남기지 않음
      else tok = this._ssoCached || "";
    }
    if (!tok && c.tokenStorage) {
      try { tok = localStorage.getItem(c.tokenStorage) || sessionStorage.getItem(c.tokenStorage) || ""; } catch (e) { console.warn("[SSO] storage", e); }
    }
    return tok;
  },
  async ssoLogin() {
    const c = this._sso();
    if (!c) return;
    const project = this.loginProject();
    const langSel = document.getElementById("inputLoginLang");
    const lang = langSel ? langSel.value : "ko";
    this._err("lockErrorMessage", "");
    const res = await ServerBackend.request("/api/auth/sso", { ssoToken: this._ssoToken(c), lang, loginProject: project });
    if (!res.ok) {
      const msg = res.network ? I18N.tf("DB 서버에 연결할 수 없습니다 ({url}).", { url: DbConnector.getApiBase() }) : (res.message || I18N.t("회사 로그인 실패"));
      this._err("lockErrorMessage", "⚠️ " + (this._offerArchived(res) || msg));
      return;
    }
    ServerBackend.setToken(res.token);
    if (Array.isArray(res.projects)) ProjectContext.projects = res.projects;
    if (project) { try { AppStore.setItem(this.LOGIN_PROJECT_KEY, project); } catch (e) { console.warn("[SSO] project", e); } }
    await this._completeLogin(res.user, { lang, landing: null, project, pwdVerified: true });
  },

  // 멤버 선택 화면 암호 초기화 (별도 인증 없이 1234 로 초기화, 다음 멤버 선택 때 변경 필수)
  //  DB 서버는 app.ini [security] self_password_reset=0 이면 거부 — 운영 전환 시 끄거나 이 기능을 빼야 함
  selfResetAllowed() {
    return !(APP_CONFIG.selfReset === false);
  },
  selfResetPassword() {
    if (!this.selfResetAllowed()) return this._err("lockErrorMessage", "암호 초기화가 꺼져 있습니다. 관리자에게 요청하세요.");
    const empInput = document.getElementById("inputSecurityEmpNo");
    const empNo = empInput ? empInput.value.trim() : "";
    if (!empNo) { this._err("lockErrorMessage", "초기화할 멤버 ID를 먼저 입력하세요."); if (empInput) empInput.focus(); return; }
    openConfirmDialog(`[${empNo}] 암호를 초기값(1234)으로 초기화할까요? 다음 멤버 선택 때 새 암호로 바꿔야 합니다.`, () => this._doSelfReset(empNo), { ok: "암호 초기화", kind: "warn" });
  },
  async _doSelfReset(empNo) {
    const res = await ServerBackend.request("/api/auth/reset-password", { empNo });
    if (!res.ok) return this._err("lockErrorMessage", res.network ? "DB 서버에 연결할 수 없습니다." : (res.message || "초기화 실패"));
    this._err("lockErrorMessage", "");
    const pwd = document.getElementById("inputSecurityPassword");
    if (pwd) { pwd.value = ""; pwd.focus(); }
    showToast(`🔄 [${empNo}] 암호를 1234로 초기화했습니다. 1234로 멤버 선택한 뒤 새 암호로 바꾸세요.`);
  },

  _registerDesc(approval) {
    this._setText("lockModalDesc", approval ? "등록하면 가입 신청이 됩니다 — 관리자 · PM 이 승인한 뒤 들어올 수 있습니다. (기본 권한: 조회)"
      : "등록 후 바로 멤버 선택할 수 있습니다. (기본 권한: 조회 — 역할은 PM 이 정함)");
  },
  async showRegister(show) {
    this._showPane(show ? "registerFormPane" : "loginFormPane");
    if (!show) return;
    this._setText("lockModalTitle", "👤 신규 멤버 등록");
    this._registerDesc(SyncManager.backend().signupApproval());
    this._err("regErrorMessage", "");
    // 멤버 선택 화면에서 고른 프로젝트의 사용자로 등록
    const pid = this.loginProject();
    const psel = document.getElementById("inputLoginProject");
    const pname = psel && psel.selectedIndex > 0 ? psel.options[psel.selectedIndex].textContent : "";
    this._setText("regProjectInfo", pid ? `가입 프로젝트: ${escapeHtml(pname || pid)}` : "⚠️ 멤버 선택 화면에서 가입할 프로젝트를 먼저 선택하세요.", true);
    const sel = document.getElementById("regSubsystem");
    if (sel) {
      let subs = (subsystemsMeta || []).map(s => s.name);
      const info = await ServerBackend.request("/api/auth/bootstrap", { projectId: pid }, "POST");
      if (info.ok && Array.isArray(info.subsystems)) subs = info.subsystems;
      if (info.ok) this._registerDesc(info.signupApproval);   // 화면을 열어 둔 사이 설정이 바뀌었을 수 있음
      sel.innerHTML = subs.map(s => `<option value="${escapeHtml(s)}" data-i18n-skip>${escapeHtml(s)}</option>`).join("");
    }
    const lang = document.getElementById("regLang");
    if (lang) lang.value = I18N.lang;
    I18N.translateTree(document.getElementById("securityLockOverlay"));
  },

  async register() {
    const v = id => (document.getElementById(id) ? document.getElementById(id).value.trim() : "");
    const empNo = v("regEmpNo");
    const name = v("regName");
    const subsystem = v("regSubsystem");
    const dept = v("regDept");
    const p1 = document.getElementById("regPwd").value;
    const p2 = document.getElementById("regPwd2").value;
    const lang = v("regLang") || "ko";
    if (!/^[A-Za-z0-9_.-]{2,30}$/.test(empNo)) return this._err("regErrorMessage", "멤버 ID는 영문/숫자/_.- 2~30자로 입력하세요.");
    if (!name) return this._err("regErrorMessage", "성명을 입력하세요.");
    if (!subsystem) return this._err("regErrorMessage", "담당 서브시스템을 선택하세요.");
    const rule = this.validateNewPassword(p1);
    if (rule) return this._err("regErrorMessage", rule);
    if (p1 !== p2) return this._err("regErrorMessage", "암호 확인이 일치하지 않습니다.");
    const pid = this.loginProject();
    if (!pid) return this._err("regErrorMessage", "멤버 선택 화면에서 가입할 프로젝트를 먼저 선택하세요.");

    const newUser = {
      empNo, name, role: "VIEWER", subsystem, dept: dept || "",
      pwdHash: await this.hashPassword(p1), lang,
      projectRoles: { [pid]: { role: "VIEWER", subsystem, dept: dept || "" } },
      registeredAt: DayUtil.stamp()
    };

    const res = await ServerBackend.request("/api/auth/register", { user: newUser, projectId: pid });
    if (!res.ok) return this._err("regErrorMessage", res.message || "등록 실패");
    showToast((res.user || {}).pending
      ? I18N.tf("✅ [{n}] 가입 신청을 받았습니다 — 관리자 · PM 이 승인하면 들어올 수 있습니다.", { n: `${name}(${empNo})` })
      : I18N.tf("✅ [{n}] 등록 완료 — 조회 권한({s})으로 들어갈 수 있습니다. 고칠 권한은 PM 에게 요청하세요.", { n: `${name}(${empNo})`, s: subsystem }));
    ["regEmpNo", "regName", "regDept", "regPwd", "regPwd2"].forEach(id => { const el = document.getElementById(id); if (el) el.value = ""; });
    const emp = document.getElementById("inputSecurityEmpNo");
    if (emp) emp.value = empNo;
    I18N.preview(lang);
    this.openLogin();
  },
});

# -*- coding: utf-8 -*-
"""[Workgroup] AI 도우미 — 서버 PC 의 claude CLI 를 요청마다 한 번 실행해 답을 돌려줌

  POST /api/ai/status  {}                                         → 켜짐 · 준비 · 쓰임새 · 이번 시간 사용 횟수
  POST /api/ai/ask     {kind, question, context, history, reqId, dryRun}
                       → {reply} (dryRun 이면 실제로 보내지 않고 가린 뒤 보낼 내용 {preview})
                         제안 꼴(output)이 있는 쓰임새는 {proposal} 도 — 답 끝의 ```json 을 같은 규칙으로 거른 것 (자료에 넣는 일은 화면이)
  POST /api/ai/cancel  {reqId}                                    → 본인 요청 취소 (CLI 프로세스 묶음 종료)

  AI 는 자료를 읽기만 함 (저장 API 를 부르지 않음). 화면이 만든 요약(context)은 서버가 다시 거름:
    ① 쓰임새별 허용 필드만 (conf/ai_schemas.json)  ② 멤버 이름 · 사번 → M01 … 별칭, 연락처 → [가림]
    ③ 크기 · 동시 실행 · 시간당 횟수 제한           ④ 답의 별칭은 실명으로 되돌려 화면에 (AI 는 실명을 받지 않음)
  AI 로 보내는 것은 자료를 밖으로 내보내는 일 → 다운로드가 제한된 멤버는 쓸 수 없고, 모든 요청을 감사 로그에 남김
  설계 · 이유: docs/design/PLAN_workgroup_ai.md
"""
import collections
import datetime
import json
import os
import re
import shlex
import shutil
import signal
import subprocess
import tempfile
import threading
import time

from . import audit, db
from .common import AuthError, MANAGER_ROLES
from .logger import write_server_log
from .settings import BASE_DIR, DB_LOCK, load_app_config
from .store import Store

SCHEMA_PATH = BASE_DIR / "conf" / "ai_schemas.json"
QUESTION_MAX = 2000
HISTORY_MAX, HISTORY_TEXT_MAX = 6, 800
LOG_TEXT_MAX = 2000
# CLI 에 넘기는 환경 변수 — 이 밖의 값(서버의 다른 비밀 등)은 넘기지 않음
ENV_KEEP = {"PATH", "PATHEXT", "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "SYSTEMROOT", "SYSTEMDRIVE", "COMSPEC", "WINDIR",
            "TEMP", "TMP", "TMPDIR", "LANG", "LC_ALL", "LC_CTYPE", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY",
            "http_proxy", "https_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "REQUESTS_CA_BUNDLE"}
ENV_KEEP_PREFIX = ("ANTHROPIC_", "CLAUDE_CODE_")
# CLI 옵션 — 서버 PC 의 claude 버전마다 아는 옵션이 달라서(예전 버전은 --restricted 를 모름), `claude --help` 에 있는 것만 씀
#  --tools "" : 도구 없음 (없는 버전은 --disallowedTools 로 도구를 하나씩 막음)
#  --restricted · --strict-mcp-config · --no-session-persistence : 내장 도구 줄이기 · MCP 무시 · 세션 저장 안 함 (있을 때만)
#  --bare : 사용자/프로젝트 설정 · 훅 · CLAUDE.md 도 무시. 단 이때 인증은 API 키만 받고 `claude /login` 로그인은 읽지 않으므로,
#           키가 없는 서버(로그인으로 시험하는 경우)에서는 붙이지 않음
CLI_OPTIONAL_FLAGS = ["--restricted", "--strict-mcp-config", "--no-session-persistence"]
CLI_BARE_ARG = "--bare"
NO_TOOLS_FALLBACK = "Bash,Edit,Write,MultiEdit,NotebookEdit,Read,Glob,Grep,LS,WebFetch,WebSearch,Task,TodoWrite"
API_KEY_ENV = ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN")
# CLI 의 인증 오류 → 화면 안내
AUTH_ERROR_HINTS = ("not logged in", "/login", "invalid api key", "authentication_error", "oauth token")
AUTH_ERROR_MESSAGE = ("서버 PC 의 AI 인증이 되어 있지 않습니다. 관리자: 서버를 실행하는 Windows 계정에 환경 변수 ANTHROPIC_API_KEY 를 넣거나 "
                      "(시험용) 그 계정으로 claude 를 실행해 /login 한 뒤 서버를 다시 시작하세요.")

RE_EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
RE_RRN = re.compile(r"(?<!\d)\d{6}-?[1-4]\d{6}(?!\d)")
RE_PHONE = re.compile(r"(?<!\d)(?:0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}|\+82[-. ]?\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4})(?!\d)")
MASK_MARK = "[가림]"
# 별칭 M01 … — 한글이 바로 붙어도("M03이") 찾도록 \b 대신 앞뒤 글자를 봄
ALIAS_RE = re.compile(r"(?<![A-Za-z0-9])M\d{2}(?!\d)")


# ---------------------------------------------------------------- 설정
def _int(c, key, default, low, high):
    try:
        return max(low, min(high, int(str(c.get(key, default)).strip() or default)))
    except ValueError:
        return default


def _on(v):
    return str(v or "").strip().lower() in ("1", "true", "yes", "on")


def config():
    """app.ini [ai] — 요청마다 읽음 (설정을 바꾸면 서버를 다시 켜지 않아도 반영)"""
    c = load_app_config(BASE_DIR)
    engine = str(c.get("ai_engine", "cli")).strip().lower()
    try:
        budget = float(str(c.get("ai_max_budget_usd", "")).strip() or 0)
    except ValueError:
        budget = 0
    out = {
        "enabled": _on(c.get("ai_enabled")),
        "engine": engine if engine in ("cli", "mock") else "cli",
        "cli_cmd": str(c.get("ai_cli_cmd", "claude")).strip() or "claude",
        "model": str(c.get("ai_model", "")).strip(),
        "timeout": _int(c, "ai_timeout_sec", 120, 10, 900),
        "max_concurrent": _int(c, "ai_max_concurrent", 2, 1, 20),
        "per_hour": _int(c, "ai_per_user_per_hour", 30, 1, 1000),
        "roles": {r.strip().upper() for r in re.split(r"[\s,]+", str(c.get("ai_roles", ""))) if r.strip()},
        "max_context": _int(c, "ai_max_context_kb", 64, 4, 1024) * 1024,
        "mask_project": _on(c.get("ai_mask_project")),
        "log_text": _on(c.get("ai_log_text")),
        "budget": budget if budget > 0 else 0,
    }
    # 관리 화면에서 바꾼 값(DB)이 app.ini 보다 앞섬 — 켜기 · 시간당 횟수 · 끈 프로젝트
    adm = admin_settings()
    out["base"] = {"enabled": out["enabled"], "perHour": out["per_hour"]}
    if adm["enabled"] is not None:
        out["enabled"] = adm["enabled"]
    if adm["perHour"]:
        out["per_hour"] = adm["perHour"]
    out["off_projects"] = set(adm["offProjects"])
    return out


META_KEY = "ai_admin"


def admin_settings():
    """관리 화면에서 정한 AI 설정 (TB_META) — 없으면 app.ini 그대로"""
    try:
        conn = Store.connect()
        try:
            row = conn.execute("SELECT META_VALUE FROM TB_META WHERE META_KEY = ?", (META_KEY,)).fetchone()
        finally:
            conn.close()
        v = json.loads(row[0]) if row else {}
    except Exception as e:
        write_server_log(f"[AI] admin settings unreadable: {e}")
        v = {}
    ph = v.get("perHour")
    return {"enabled": v["enabled"] if isinstance(v.get("enabled"), bool) else None,
            "perHour": max(1, min(1000, int(ph))) if isinstance(ph, int) and ph > 0 else None,
            "offProjects": sorted({str(p) for p in (v.get("offProjects") or []) if p})}


def _save_admin(v):
    with DB_LOCK:
        conn = Store.connect()
        try:
            db.upsert(conn.cursor(), "TB_META", {"META_KEY": META_KEY, "META_VALUE": json.dumps(v, ensure_ascii=False)}, ["META_KEY"])
            conn.commit()
        finally:
            conn.close()


_schema_cache = {"mtime": None, "data": None}


def schemas():
    try:
        m = SCHEMA_PATH.stat().st_mtime
        if _schema_cache["mtime"] != m:
            _schema_cache["data"] = json.loads(SCHEMA_PATH.read_text(encoding="utf-8"))
            _schema_cache["mtime"] = m
    except (OSError, ValueError) as e:
        write_server_log(f"[AI] schema read failed: {e}")
        if _schema_cache["data"] is None:
            _schema_cache["data"] = {"kinds": {}}
    return _schema_cache["data"]


# ---------------------------------------------------------------- 허용 필드만 남기기
def clean(spec, v):
    """spec(ai_schemas.json) 에 맞는 값만 남김 — 모르는 키는 지우고, 글은 자르고, 목록은 건수 제한"""
    t = spec.get("type")
    if t == "text":
        return None if v is None else str(v)[: int(spec.get("max", 200))]
    if t == "num":
        if isinstance(v, bool):
            return None
        if isinstance(v, (int, float)):
            return v
        try:
            return float(str(v))
        except ValueError:
            return None
    if t == "list":
        if not isinstance(v, list):
            return None
        out = [clean(spec["of"], x) for x in v[: int(spec.get("max", 50))]]
        return [x for x in out if x is not None]
    if t == "obj":
        if not isinstance(v, dict):
            return None
        out = {}
        for k, sub in spec.get("of", {}).items():
            if k in v:
                x = clean(sub, v[k])
                if x is not None:
                    out[k] = x
        return out
    return None


# ---------------------------------------------------------------- 가림 (멤버 이름 · 사번 · 연락처)
class Masker:
    """멤버 이름 · 사번 → M01 … (긴 것부터 바꿔 부분 일치 방지), 연락처 꼴 → [가림]. unmask 로 별칭 → 이름"""

    def __init__(self, users, project_name="", mask_project=False):
        self.pairs, self.back = [], {}
        seen = set()
        rows = sorted((u for u in (users or []) if isinstance(u, dict) and u.get("empNo")), key=lambda u: str(u.get("empNo")))
        for i, u in enumerate(rows, 1):
            alias = f"M{i:02d}"
            name = str(u.get("name") or "").strip()
            self.back[alias] = name or str(u["empNo"])
            words = {str(u["empNo"]).strip(), name}
            if " " in name:
                words.add(name.split(" ")[0])   # "김총괄 수석PM" → "김총괄" 로만 쓴 곳도
            for w in words:
                if len(w) >= 2 and w.lower() not in seen:
                    seen.add(w.lower())
                    self.pairs.append((w, alias))
        if mask_project and len(str(project_name or "").strip()) >= 2:
            self.pairs.append((str(project_name).strip(), "프로젝트"))
        self.pairs.sort(key=lambda p: -len(p[0]))
        # 영문 · 숫자 ID(qa_han · pm01)는 낱말 전체만 ("QA팀" · "aqua" 를 바꾸지 않게), 한글 이름은 어디든 (조사가 붙음)
        pat = lambda w: (r"(?<![A-Za-z0-9_])" + re.escape(w) + r"(?![A-Za-z0-9_])") if re.fullmatch(r"[A-Za-z0-9_.\-]+", w) else re.escape(w)
        self._re = re.compile("|".join(pat(w) for w, _ in self.pairs), re.IGNORECASE) if self.pairs else None
        self._map = {w.lower(): a for w, a in self.pairs}
        self.counts = {"members": 0, "contacts": 0}

    def text(self, s):
        s = str(s)
        for rx in (RE_EMAIL, RE_RRN, RE_PHONE):
            s, n = rx.subn(MASK_MARK, s)
            self.counts["contacts"] += n
        if self._re:
            def rep(m):
                a = self._map.get(m.group(0).lower(), m.group(0))
                if a.startswith("M"):
                    self.counts["members"] += 1
                return a
            s = self._re.sub(rep, s)
        return s

    def value(self, v):
        if isinstance(v, str):
            return self.text(v)
        if isinstance(v, list):
            return [self.value(x) for x in v]
        if isinstance(v, dict):
            return {k: self.value(x) for k, x in v.items()}
        return v

    def unmask(self, s):
        return ALIAS_RE.sub(lambda m: self.back.get(m.group(0), m.group(0)), str(s or ""))

    def unmask_value(self, v):
        if isinstance(v, str):
            return self.unmask(v)
        if isinstance(v, list):
            return [self.unmask_value(x) for x in v]
        if isinstance(v, dict):
            return {k: self.unmask_value(x) for k, x in v.items()}
        return v


# ---------------------------------------------------------------- 사용량 제한
class Limiter:
    """서버 전체 동시 실행 · 사람마다 동시 1건 · 사람마다 1시간 횟수 (서버 메모리 — 다시 켜면 0부터)"""
    lock = threading.Lock()
    running = {}                        # empNo → 실행 중 건수
    recent = collections.defaultdict(collections.deque)   # empNo → 최근 1시간 요청 시각

    @classmethod
    def used(cls, emp):
        q, edge = cls.recent[emp], time.time() - 3600
        while q and q[0] < edge:
            q.popleft()
        return len(q)

    @classmethod
    def acquire(cls, emp, cfg):
        with cls.lock:
            if cls.running.get(emp):
                raise AuthError("앞의 AI 요청이 아직 실행 중입니다. 끝나거나 취소한 뒤 다시 보내세요.", 429, "AI_BUSY")
            if sum(cls.running.values()) >= cfg["max_concurrent"]:
                raise AuthError("다른 멤버의 AI 요청이 실행 중입니다. 잠시 뒤 다시 보내세요.", 429, "AI_BUSY")
            if cls.used(emp) >= cfg["per_hour"]:
                raise AuthError(f"AI 요청은 1시간에 {cfg['per_hour']}번까지입니다. 잠시 뒤 다시 보내세요.", 429, "AI_LIMIT")
            cls.running[emp] = 1
            cls.recent[emp].append(time.time())

    @classmethod
    def release(cls, emp):
        with cls.lock:
            cls.running.pop(emp, None)


# ---------------------------------------------------------------- CLI 실행
RUNNING = {}            # reqId → (empNo, Popen)
LAST_MODEL = {"name": ""}   # CLI 가 마지막으로 답한 모델 (CLI 기본 모델을 쓸 때 화면에 보여 주려고)
_RUN_LOCK = threading.Lock()
_ready_cache = {"key": None, "at": 0.0, "value": (False, "")}


def _cli_tokens(cli_cmd):
    return shlex.split(cli_cmd, posix=(os.name != "nt"))


def _resolve(cli_cmd):
    tokens = _cli_tokens(cli_cmd)
    if not tokens:
        return None, []
    exe = shutil.which(tokens[0]) or (tokens[0] if os.path.isfile(tokens[0]) else None)
    return exe, tokens[1:]


def _env():
    return {k: v for k, v in os.environ.items() if k in ENV_KEEP or k.startswith(ENV_KEEP_PREFIX)}


def _popen_kw():
    if os.name == "nt":
        return {"creationflags": getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0x200) | getattr(subprocess, "CREATE_NO_WINDOW", 0)}
    return {"start_new_session": True}


def _kill_tree(proc):
    """CLI 와 그 아래 프로세스까지 (Windows .cmd 안의 node 가 남지 않게)"""
    if proc.poll() is not None:
        return
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=15)
        else:
            os.killpg(proc.pid, signal.SIGKILL)
    except (OSError, subprocess.SubprocessError):
        pass
    try:
        proc.kill()
    except OSError:
        pass


def auth_mode():
    """api_key = 환경 변수의 키로 --bare 실행 / login = 서버 계정의 claude /login 로그인"""
    return "api_key" if any(os.environ.get(k) for k in API_KEY_ENV) else "login"


def model_name(cfg):
    """설정한 모델 → 없으면 CLI 가 마지막으로 쓴 모델 → 없으면 "" (화면은 「CLI 기본」)"""
    if cfg["engine"] == "mock":
        return "mock"
    return cfg["model"] or LAST_MODEL["name"]


def cli_ready(cfg):
    """CLI 를 찾을 수 있고 `--version` 이 답하는지 (10분 동안 기억)"""
    if cfg["engine"] == "mock":
        return True, "mock"
    key = cfg["cli_cmd"]
    if _ready_cache["key"] == key and time.time() - _ready_cache["at"] < 600:
        return _ready_cache["value"]
    exe, rest = _resolve(cfg["cli_cmd"])
    value = (False, "CLI 를 찾을 수 없음")
    if exe:
        try:
            p = subprocess.run([exe] + rest + ["--version"], capture_output=True, text=True, encoding="utf-8", errors="replace",
                               timeout=20, env=_env(), cwd=tempfile.gettempdir())
            ver = (p.stdout or p.stderr or "").strip().splitlines()
            value = (p.returncode == 0, (ver[0] if ver else "")[:80])
        except (OSError, subprocess.SubprocessError) as e:
            value = (False, str(e)[:80])
    _ready_cache.update(key=key, at=time.time(), value=value)
    return value


_options_cache = {"key": None, "at": 0.0, "value": set()}


def cli_options(exe, rest):
    """`claude --help` 에 나오는 옵션 이름 모음 (10분 동안 기억). 읽지 못하면 빈 모음 → 꼭 필요한 옵션만 씀"""
    key = (exe, tuple(rest))
    if _options_cache["key"] == key and time.time() - _options_cache["at"] < 600:
        return _options_cache["value"]
    value = set()
    try:
        p = subprocess.run([exe] + rest + ["--help"], capture_output=True, text=True, encoding="utf-8", errors="replace",
                           timeout=20, env=_env(), cwd=tempfile.gettempdir())
        value = set(re.findall(r"(?<![\w-])--[A-Za-z][A-Za-z-]*", (p.stdout or "") + (p.stderr or "")))
    except (OSError, subprocess.SubprocessError):
        pass
    _options_cache.update(key=key, at=time.time(), value=value)
    return value


def build_cli_args(cfg, exe, rest, sys_file, system):
    """→ (명령 목록, 표준입력 앞에 붙일 글). 이 CLI 가 아는 옵션만 넣음"""
    has = cli_options(exe, rest).__contains__
    args = [exe] + rest + ["-p"]
    if auth_mode() == "api_key" and has(CLI_BARE_ARG):
        args.append(CLI_BARE_ARG)
    args += [flag for flag in CLI_OPTIONAL_FLAGS if has(flag)]
    if has("--tools"):
        args += ["--tools", ""]
    elif has("--disallowedTools"):
        args += ["--disallowedTools", NO_TOOLS_FALLBACK]
    args += ["--output-format", "json"]
    stdin_prefix = ""
    if has("--system-prompt-file"):
        args += ["--system-prompt-file", sys_file]
    elif has("--system-prompt"):
        args += ["--system-prompt", system]
    else:   # 지시문 옵션이 없는 버전: 질문 앞에 붙여 보냄
        stdin_prefix = system + "\n\n"
    if cfg["model"]:
        args += ["--model", cfg["model"]]
    if cfg["budget"] and has("--max-budget-usd"):
        args += ["--max-budget-usd", str(cfg["budget"])]
    return args, stdin_prefix


def run_cli(cfg, system, prompt, req_id, emp):
    """→ (ok, 답, 오류 메시지, 비용 USD 또는 None)"""
    exe, rest = _resolve(cfg["cli_cmd"])
    if not exe:
        return False, "", "서버에서 AI 프로그램(claude CLI)을 찾을 수 없습니다. 관리자에게 알려 주세요.", None
    work = tempfile.mkdtemp(prefix="pmhub_ai_")
    try:
        sys_file = os.path.join(work, "system.txt")
        with open(sys_file, "w", encoding="utf-8") as f:
            f.write(system)
        args, stdin_prefix = build_cli_args(cfg, exe, rest, sys_file, system)
        prompt = stdin_prefix + prompt
        proc = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                cwd=work, env=_env(), **_popen_kw())
        with _RUN_LOCK:
            RUNNING[req_id] = (emp, proc)
        try:
            out, err = proc.communicate(prompt.encode("utf-8"), timeout=cfg["timeout"])
        except subprocess.TimeoutExpired:
            _kill_tree(proc)
            proc.communicate()
            return False, "", f"AI 응답 시간이 지났습니다 ({cfg['timeout']}초).", None
        finally:
            with _RUN_LOCK:
                RUNNING.pop(req_id, None)
        out = out.decode("utf-8", "replace").strip()
        err = err.decode("utf-8", "replace").strip()
        if getattr(proc, "_pmhub_cancelled", False):
            return False, "", "취소했습니다.", None
        try:
            data = json.loads(out) if out.startswith("{") else None
        except ValueError:
            data = None
        if isinstance(data, dict):
            cost = data.get("total_cost_usd")
            used = [m for m in (data.get("modelUsage") or {}) if "haiku" not in m] or list(data.get("modelUsage") or {})
            if used:   # 보조로 쓰는 작은 모델(haiku)보다 답을 쓴 모델을 보여 줌
                LAST_MODEL["name"] = str(used[0])[:80]
            text = str(data.get("result") or "").strip()
            if data.get("is_error") or proc.returncode != 0:
                return False, "", _clean_err(text or err or f"종료 코드 {proc.returncode}", work), cost
            return (True, text, "", cost) if text else (False, "", "AI 가 빈 답을 돌려주었습니다.", cost)
        if proc.returncode != 0:
            return False, "", _clean_err(err or out or f"종료 코드 {proc.returncode}", work), None
        return (True, out, "", None) if out else (False, "", "AI 가 빈 답을 돌려주었습니다.", None)
    except OSError as e:
        return False, "", _clean_err(f"AI 프로그램 실행 오류: {e}", work), None
    finally:
        shutil.rmtree(work, ignore_errors=True)


def _clean_err(msg, work):
    """오류 글에서 서버 폴더 경로 · 키 꼴을 지우고 400자까지 (인증 오류는 관리자 안내로)"""
    if any(h in str(msg).lower() for h in AUTH_ERROR_HINTS):
        return AUTH_ERROR_MESSAGE
    if "unknown option" in str(msg).lower():
        return "서버 PC 의 claude CLI 가 모르는 옵션입니다 (" + str(msg)[:120] + "). 관리자: 서버 PC 에서 claude update 로 CLI 를 새로 받으세요."
    msg = str(msg).replace(work, "<tmp>").replace(str(BASE_DIR), "<server>")
    msg = re.sub(r"sk-[A-Za-z0-9_-]{8,}", "sk-…", msg)
    return msg[:400]


def cancel(req_id, emp):
    with _RUN_LOCK:
        item = RUNNING.get(req_id)
    if not item or str(item[0]).lower() != str(emp).lower():
        return False
    item[1]._pmhub_cancelled = True
    _kill_tree(item[1])
    return True


def run_mock(kind_label, prompt, masker, kind="", ctx=None):
    """시험용 — CLI 를 부르지 않고 받은 내용의 모양을 돌려줌 (가림 결과 · 크기 확인). 제안 꼴이 있는 쓰임새는 정해진 제안 JSON 도"""
    q = prompt.rsplit("[질문]\n", 1)[-1]
    text = (f"[시험 응답 — AI 를 부르지 않음] 쓰임새: {kind_label}\n"
            f"- 보낸 글자: {len(prompt):,}자 · 가린 이름 {masker.counts['members']}곳 · 연락처 {masker.counts['contacts']}곳\n"
            f"- 받은 질문: {q.strip()[:300]}")
    prop = _mock_proposal(kind, ctx or {})
    if prop is not None:
        text += "\n\n```json\n" + json.dumps(prop, ensure_ascii=False) + "\n```"
    return text


def _mock_proposal(kind, ctx):
    """meeting_actions: 결정이 적힌 안건마다 한 건(담당 = 첫 참석자, 목표일 = 회의 7일 뒤) · voc_triage: 미판정 VOC 를 결함 · 보통 · 중으로"""
    if kind == "meeting_actions":
        m = ctx.get("meeting") or {}
        who = (m.get("attendees") or [""])[0]
        try:
            due = (datetime.date.fromisoformat(m.get("date") or "") + datetime.timedelta(days=7)).isoformat()
        except ValueError:
            due = ""
        return {"actions": [{"title": f"{a.get('title', '')} 후속 조치", "content": a.get("decision", "")[:300], "assignee": who, "targetDate": due}
                            for a in (m.get("agendas") or []) if str(a.get("decision") or "").strip()][:5]}
    if kind == "voc_triage":
        vs = [v for v in (ctx.get("vocs") or []) if (v.get("vocType") or "미판정") == "미판정"][:5]
        dup = [v.get("id") for v in (ctx.get("vocs") or [])][:2]
        return {"changes": [{"id": v.get("id"), "vocType": "결함", "severity": "보통", "priority": "중", "reason": "시험 응답"} for v in vs],
                "duplicates": [{"ids": dup, "reason": "시험 응답"}] if len(dup) == 2 else []}
    return None


# ---------------------------------------------------------------- 제안 JSON (output 이 있는 쓰임새)
RE_JSON_BLOCK = re.compile(r"```(?:json)?\s*(\{.*?\})\s*```", re.S)


def output_rule(spec):
    if not spec.get("output"):
        return ""
    ex = json.dumps(spec.get("output_example") or {}, ensure_ascii=False)
    return (" 설명은 짧게 쓰고, 답 끝에 제안을 ```json 블록 하나로 붙이세요. 꼴(키 이름 그대로): " + ex +
            " — 제안할 것이 없으면 빈 목록으로.")


def split_proposal(reply, spec):
    """답에서 마지막 ```json 블록을 떼어 output 규칙으로 거름 → (나머지 글, 제안 | None)"""
    if not spec.get("output"):
        return reply, None
    blocks = list(RE_JSON_BLOCK.finditer(reply or ""))
    if not blocks:
        return reply, None
    b = blocks[-1]
    try:
        raw = json.loads(b.group(1))
    except ValueError:
        return reply, None
    prop = clean({"type": "obj", "of": spec["output"]}, raw)
    return (reply[:b.start()] + reply[b.end():]).strip(), prop


# ---------------------------------------------------------------- 프롬프트
def build_prompt(kind, ctx, history, question):
    parts = [f'<project_data kind="{kind}">', json.dumps(ctx, ensure_ascii=False, indent=1), "</project_data>", ""]
    if history:
        parts.append("[이전 대화]")
        parts += [f"- {'사용자' if h['role'] == 'user' else 'AI'}: {h['text']}" for h in history]
        parts.append("")
    parts += ["[질문]", question]
    return "\n".join(parts)


def _history(raw, masker):
    out = []
    for h in (raw if isinstance(raw, list) else [])[-HISTORY_MAX:]:
        if isinstance(h, dict) and str(h.get("text") or "").strip():
            out.append({"role": "user" if h.get("role") == "user" else "ai", "text": masker.text(str(h["text"]).strip()[:HISTORY_TEXT_MAX])})
    return out


def _masker(info, cfg):
    data, _ = Store.load(["projectUsers", "projectConfig"], info["projectId"], info)
    pname = (data.get("projectConfig") or {}).get("projectName", "")
    return Masker(data.get("projectUsers") or [], pname, cfg["mask_project"])


# ---------------------------------------------------------------- 권한
def _check(h, info, cfg):
    """쓸 수 있는 사람인지 → 아니면 AuthError (다운로드 제한은 감사 로그에도)"""
    if not cfg["enabled"]:
        raise AuthError("AI 도우미가 꺼져 있습니다 (관리 > 감사 로그의 AI 설정 또는 app.ini [ai] ai_enabled).", 403, "AI_DISABLED")
    if cfg["roles"] and info.get("role") not in cfg["roles"]:
        raise AuthError("AI 도우미를 쓸 수 있는 역할이 아닙니다.", 403, "AI_ROLE")
    if info.get("projectId") in cfg["off_projects"]:
        raise AuthError("이 프로젝트에서는 AI 도우미를 꺼 두었습니다 — Admin · PM 에게 요청하세요.", 403, "AI_PROJECT_OFF")
    if audit.no_download(info):
        audit.by(h, info, "AI_BLOCKED", "AI 도우미", "다운로드 제한 멤버")
        raise AuthError("다운로드가 제한된 계정은 AI 도우미를 쓸 수 없습니다 — PM 에게 요청하세요.", 403, "DOWNLOAD_BLOCKED")


def _blocked_reason(info, cfg):
    if not cfg["enabled"]:
        return "AI_DISABLED"
    if cfg["roles"] and info.get("role") not in cfg["roles"]:
        return "AI_ROLE"
    if info.get("projectId") in cfg["off_projects"]:
        return "AI_PROJECT_OFF"
    if audit.no_download(info):
        return "DOWNLOAD_BLOCKED"
    return ""


# ---------------------------------------------------------------- API
def api_status(h, req):
    info = h._require_user(req=req)
    cfg = config()
    kinds = schemas().get("kinds", {})
    ready, ver = cli_ready(cfg) if cfg["enabled"] else (False, "")
    allowed = [{"kind": k, "label": v.get("label", k), "sends": v.get("sends", "")} for k, v in kinds.items()
               if not v.get("roles") or info.get("role") in v["roles"]]
    h._send_json(200, {"ok": True, "enabled": cfg["enabled"], "engine": cfg["engine"], "ready": bool(ready), "cli": ver,
                       "model": model_name(cfg), "auth": auth_mode(), "maskProject": bool(cfg.get("mask_project")),
                       "blocked": _blocked_reason(info, cfg), "kinds": allowed,
                       "limits": {"perHour": cfg["per_hour"], "used": Limiter.used(info["empNo"]), "maxContextKb": cfg["max_context"] // 1024,
                                  "timeoutSec": cfg["timeout"]}})


def api_ask(h, req):
    info = h._require_user(req=req)
    cfg = config()
    _check(h, info, cfg)
    sch = schemas()
    kind = str(req.get("kind") or "")
    spec = sch.get("kinds", {}).get(kind)
    if not spec:
        raise AuthError("알 수 없는 AI 쓰임새입니다.", 400, "AI_KIND")
    if spec.get("roles") and info.get("role") not in spec["roles"]:
        raise AuthError("이 쓰임새를 쓸 수 있는 역할이 아닙니다.", 403, "AI_KIND_FORBIDDEN")
    question = str(req.get("question") or "").strip()[:QUESTION_MAX]
    if not question:
        raise AuthError("질문을 입력하세요.", 400, "AI_EMPTY")
    masker = _masker(info, cfg)
    ctx = masker.value(clean({"type": "obj", "of": spec.get("context", {})}, req.get("context") or {}) or {})
    history = _history(req.get("history"), masker)
    prompt = build_prompt(kind, ctx, history, masker.text(question))
    size = len(prompt.encode("utf-8"))
    if size > cfg["max_context"]:
        raise AuthError(f"보낼 내용이 너무 큽니다 ({size // 1024}KB, 한도 {cfg['max_context'] // 1024}KB). 범위를 줄여 주세요.", 413, "AI_TOO_LARGE")
    system = (sch.get("common_system", "") + " " + spec.get("system", "") + output_rule(spec)).strip()
    if req.get("dryRun"):
        h._send_json(200, {"ok": True, "preview": prompt, "system": system, "promptChars": len(prompt), "masked": masker.counts})
        return
    req_id = re.sub(r"[^A-Za-z0-9_-]", "", str(req.get("reqId") or ""))[:40] or f"r{int(time.time() * 1000)}"
    Limiter.acquire(info["empNo"], cfg)
    started = time.time()
    try:
        if cfg["engine"] == "mock":
            ok, reply, err, cost = True, run_mock(spec.get("label", kind), prompt, masker, kind, ctx), "", None
        else:
            ok, reply, err, cost = run_cli(cfg, system, prompt, req_id, info["empNo"])
    finally:
        Limiter.release(info["empNo"])
    ms = int((time.time() - started) * 1000)
    detail = [("성공" if ok else "오류"), f"보냄 {len(prompt):,}자", f"가림 이름 {masker.counts['members']} · 연락처 {masker.counts['contacts']}", f"{ms}ms"]
    if cost is not None:
        detail.append(f"${cost}")
    if err:
        detail.append(err[:200])
    if cfg["log_text"]:
        detail.append("질문: " + masker.text(question)[:LOG_TEXT_MAX // 2])
        if ok:
            detail.append("답: " + reply[:LOG_TEXT_MAX // 2])
    audit.by(h, info, "AI_ASK", spec.get("label", kind), " · ".join(detail))
    if not ok:
        code = "AI_TIMEOUT" if "시간이 지났" in err else ("AI_CANCELLED" if err == "취소했습니다." else "AI_CLI_ERROR")
        h._send_json(502, {"ok": False, "message": err, "code": code, "reqId": req_id, "elapsedMs": ms})
        return
    text, prop = split_proposal(reply, spec)
    out = {"ok": True, "reply": masker.unmask(text), "reqId": req_id, "elapsedMs": ms,
           "promptChars": len(prompt), "masked": masker.counts, "engine": cfg["engine"], "model": model_name(cfg)}
    if spec.get("output"):
        out["proposal"] = masker.unmask_value(prop) if prop is not None else None
    h._send_json(200, out)


def api_cancel(h, req):
    info = h._require_user(req=req)
    ok = cancel(re.sub(r"[^A-Za-z0-9_-]", "", str(req.get("reqId") or ""))[:40], info["empNo"])
    h._send_json(200, {"ok": True, "cancelled": ok})


def _is_admin(info):
    return info.get("baseRole") == "SYS_ADMIN" or info.get("role") == "SYS_ADMIN"


def api_settings(h, req):
    """관리 화면: Admin 은 켜기 · 시간당 횟수, Admin · PM 은 지금 프로젝트에서 끄기 (save 가 없으면 읽기만)"""
    info = h._require_user(req=req)
    if info.get("role") not in MANAGER_ROLES and not _is_admin(info):
        raise AuthError("AI 설정은 Admin · PM 만 바꿀 수 있습니다.", 403)
    admin, pid = _is_admin(info), info["projectId"]
    if req.get("save"):
        cur = admin_settings()
        changes = []
        if admin and "enabled" in req:
            cur["enabled"] = bool(req["enabled"])
            changes.append("사용 " + ("켬" if cur["enabled"] else "끔"))
        if admin and "perHour" in req:
            try:
                cur["perHour"] = max(1, min(1000, int(req["perHour"])))
            except (TypeError, ValueError):
                raise AuthError("1시간 요청 수는 1 ~ 1000 사이 숫자로 넣어 주세요.", 400)
            changes.append(f"1시간 {cur['perHour']}번")
        if "projectOff" in req:
            offs = set(cur["offProjects"])
            (offs.add if req["projectOff"] else offs.discard)(pid)
            cur["offProjects"] = sorted(offs)
            changes.append(f"프로젝트 {pid} " + ("끔" if req["projectOff"] else "켬"))
        _save_admin(cur)
        audit.by(h, info, "AI_SETTINGS", "AI 도우미", " · ".join(changes))
    cfg = config()
    out = {"ok": True, "admin": admin, "enabled": cfg["enabled"], "perHour": cfg["per_hour"], "base": cfg["base"],
           "projectOff": pid in cfg["off_projects"]}
    if admin:
        out["offProjects"] = sorted(cfg["off_projects"])
    h._send_json(200, out)


def check(cfg, test=False):
    """관리자 점검: CLI 위치 · 버전 · 인증 방식 · 쓸 옵션, test 면 짧은 질문을 실제로 한 번 보냄 (AI 를 꺼 둔 상태에서도)"""
    exe, rest = _resolve(cfg["cli_cmd"])
    out = {"engine": cfg["engine"], "cliCmd": cfg["cli_cmd"], "cliPath": exe or "", "auth": auth_mode(),
           "model": model_name(cfg), "enabled": cfg["enabled"]}
    if cfg["engine"] == "mock":
        out.update(ready=True, version="mock", options=[], test=None)
        return out
    _ready_cache["key"] = None   # 점검은 늘 새로 확인 (CLI 를 바꾼 뒤 바로 볼 수 있게)
    _options_cache["key"] = None
    ready, version = cli_ready(cfg)
    out.update(ready=bool(ready), version=version)
    if not exe:
        out.update(options=[], test=None)
        return out
    args, prefix = build_cli_args(cfg, exe, rest, "<system.txt>", "<system>")
    out["options"] = [a for a in args[1 + len(rest):] if a.startswith("--")]
    out["systemInPrompt"] = bool(prefix)
    if test:
        started = time.time()
        ok, reply, err, cost = run_cli(cfg, "짧게 답하세요.", "연결 점검입니다. OK 라고만 답하세요.", f"check{int(started)}", "admin-check")
        out["test"] = {"ok": ok, "reply": reply[:200], "error": err, "cost": cost, "model": model_name(cfg),
                       "elapsedMs": int((time.time() - started) * 1000)}
    else:
        out["test"] = None
    return out


def api_check(h, req):
    """AI 도우미를 쓸 수 있는지 (켜짐 · 권한 · 남은 횟수)"""
    info = h._require_user(req=req)
    if not _is_admin(info):
        raise AuthError("AI 점검은 Admin 만 할 수 있습니다.", 403)
    out = check(config(), bool(req.get("test")))
    if out.get("test"):
        audit.by(h, info, "AI_SETTINGS", "AI 점검", ("성공" if out["test"]["ok"] else "오류") + f" · {out['test']['elapsedMs']}ms")
    out["ok"] = True
    h._send_json(200, out)


ROUTES = {
    "/api/ai/check": api_check,
    "/api/ai/settings": api_settings,
    "/api/ai/status": api_status,
    "/api/ai/ask": api_ask,
    "/api/ai/cancel": api_cancel,
}

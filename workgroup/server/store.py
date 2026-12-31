# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 자료 읽기 · 저장 (권한 → 규칙 → 충돌 → 합치기 → 쓰기 순서) — 화면 쪽 LocalBackend 와 같은 순서"""
from . import approvals, db, history
from .settings import BODY_FIELDS, DATASETS, DB_LOCK, DEFAULT_PROJECT, READ_NO_LOCK
from .common import AuthError, dkey, now_str, to_int
from .permission import (
    PERM,
    allows,
    apply_patch,
    can_write,
    clamp_progress,
    field_only,
    merge_parts,
    moved_out,
    normalize_role,
    own_rows,
    owns,
    row_filter,
    row_visible,
    scope_view,
    sees_all,
    split_parts,
    upper_changed,
)
from .row_stamp import same_rows, self_stamp
from .dataset_io import DatasetIo
from .mirror_writer import MirrorWriter
from .user_store import UserStore
from .audit import diff_events as audit_diff


class Store:
    @classmethod
    def body_rows(cls, key: str, ids, pid: str = DEFAULT_PROJECT, user=None):
        """열 때 부르는 본문: 권한으로 거른 목록에서 ids 행만 머리 + 본문"""
        if key not in BODY_FIELDS:
            raise AuthError("본문을 따로 불러오는 자료가 아닙니다.", 400)
        want = {str(i) for i in (ids or [])}
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = db.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                cur = conn.cursor()
                value, r = DatasetIo.read_view(cur, dkey(pid, key))
                value, _ = own_rows(key, value, r, user, pid)
                if user:
                    value, _ = scope_view(key, value, {}, user, DatasetIo.read_view(cur, dkey(pid, "projectConfig"))[0] or {})
                rows = [x for x in (value or []) if isinstance(x, dict) and str(x.get("id", "")) in want]
                return DatasetIo.with_bodies(cur, dkey(pid, key), rows)
            finally:
                conn.close()

    @classmethod
    def fill_lite(cls, data, pid: str = DEFAULT_PROJECT):
        """화면이 보낸 자료(복원 지점 등)의 _lite 행을 서버의 본문으로 채움"""
        if not isinstance(data, dict):
            return data
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = db.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                cur = conn.cursor()
                for base in BODY_FIELDS:
                    rows = data.get(base)
                    if not isinstance(rows, list) or not any(isinstance(x, dict) and x.get("_lite") for x in rows):
                        continue
                    ids = [str(x.get("id")) for x in rows if isinstance(x, dict) and x.get("_lite")]
                    full = DatasetIo.with_bodies(cur, dkey(pid, base), rows, ids)
                    data[base] = [{k: v for k, v in x.items() if k != "_lite"} if isinstance(x, dict) else x for x in full]
            finally:
                conn.close()
        return data

    @classmethod
    def load(cls, keys=None, pid: str = DEFAULT_PROJECT, user=None, full=False) -> tuple:
        """full=True: 본문까지 (프로젝트 내보내기 · 서버 안 쓰임). 아니면 본문 자료는 머리만(_lite)"""
        keys = [k for k in (keys or DATASETS.keys()) if k in DATASETS]
        data, revs = {}, {}
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = db.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                cur = conn.cursor()
                cfg = DatasetIo.read_view(cur, dkey(pid, "projectConfig"))[0] or {}
                deps = DatasetIo.read_view(cur, dkey(pid, "dependencyData"))[0] if "wbsData" in keys and user and not sees_all(user, cfg) else None
                u = user or {}
                for k in keys:
                    value, r = DatasetIo.read_view(cur, dkey(pid, k))
                    # 같은 자료 · 같은 보기 조건이면 앞 사람이 만든 결과를 그대로 (대형: 동시 로그인 때 사람마다 다시 거르지 않게)
                    who = (u.get("role"), u.get("subsystem"), u.get("empNo") if k in ("todosData", "staffingData") else "",
                           u.get("name") if k == "meetingsData" else "")
                    value, r = DatasetIo.memo(("own", pid, k) + who, (value, r), lambda: own_rows(k, value, r, user, pid))
                    if user:
                        view = cfg.get("viewAllSubsystems") is not False
                        value, r = DatasetIo.memo(("scope", pid, k, view) + who, (value, r, deps), lambda: scope_view(k, value, r, user, cfg, deps))
                    if k in BODY_FIELDS and isinstance(value, list):
                        value = DatasetIo.with_bodies(cur, dkey(pid, k), value) if full else DatasetIo.memo(("lite", k), (value,), lambda: DatasetIo.lite_view(k, value))
                    if value is not None:
                        data[k] = DatasetIo.memo(("pub", k), (value,), lambda: DatasetIo.public_value(k, value))
                    revs[k] = r
            finally:
                conn.close()
        return data, revs

    @classmethod
    def save(cls, user: dict, changes: dict, force: bool = False, pid: str = DEFAULT_PROJECT, guard=None):
        """changes = {key: {"parts": {part: rows|row|None}, "base": {part: rev}}}
        guard(cur) → 막힌 항목 목록 ([Workgroup] 체크아웃 잠금 — server/locks.py). 하나라도 있으면 아무것도 저장하지 않음"""
        with DB_LOCK:
            conn = db.connect()
            try:
                cur = conn.cursor()
                if guard:
                    locked = guard(cur)
                    if locked:
                        conn.commit()
                        return {"ok": False, "locked": locked}
                job = SaveJob(cur, user, pid, force)
                for key, change in (changes or {}).items():
                    if key in DATASETS and isinstance(change, dict):
                        job.check(key, change)
                if job.conflicts and not force:
                    return {"ok": False, "conflict": True, "conflicts": job.conflicts}
                for key, ok_parts in job.accepted.items():
                    job.write(key, ok_parts)
                job.write_history()
                MirrorWriter.write(cur, job.accepted.keys(), pid, {key: set(parts) for key, parts in job.accepted.items()})
                conn.commit()
                return job.result()
            finally:
                conn.close()


class SaveJob:
    """저장 요청 하나: check(자료 묶음마다 받을 파티션을 가림) → write(합쳐서 씀) → write_history → result"""

    def __init__(self, cur, user, pid, force):
        self.cur, self.user, self.pid, self.force = cur, user, pid, force
        self.who = f"{user.get('name', '')}({user['empNo']})"
        self.current = {}         # key → (저장본, 버전표)
        self.accepted = {}        # key → {part: 받을 값}
        self.blocked, self.conflicts, self.row_conflicts, self.row_refused = [], [], [], []
        self.out_data, self.out_revs, self.events, self.history_rows = {}, {}, [], []

    def _view(self, key):
        """저장본은 읽기 캐시에서 (다시 풀지 않음) — 고치지 않고 새 목록 · 새 행으로만 다룸"""
        return DatasetIo.read_view(self.cur, dkey(self.pid, key))

    # ---- 1) 받을 것 가리기 ----
    def check(self, key: str, change) -> None:
        value, revs = self._view(key)
        revs = dict(revs or {})   # 버전표는 복사해서 고침
        self.current[key] = (value, revs)
        server_parts = split_parts(key, value) if value is not None else {}
        base = change.get("base") or {}
        kinds = approvals.kinds_of(key)   # 이 자료에 걸린 승인 대상 (core/approvals.js)
        marks = approvals.marks_of(key)
        cfg = (self._view("projectConfig")[0] or {}) if kinds or key in ("wbsData", "meetingsData", "weeklyReportsData") else {}
        roles = approvals.member_roles(self._view("projectUsers")[0], self.pid, normalize_role) if kinds or marks else []
        ok_parts, refused_in = {}, {}
        for part, incoming in (change.get("parts") or {}).items():
            stored = server_parts.get(part)
            if isinstance(incoming, list):
                incoming = [x for x in incoming if not (isinstance(x, dict) and x.get("_ref"))]   # 보기용 요약 행은 저장하지 않음
            if self._scope_blocked(key, part, incoming, stored, cfg):
                continue
            # 자료를 고칠 권한이 없는 승인자(고객 PMO): 승인 · 반려 · 승인 취소만 받고 그 밖은 서버 값 그대로 (승인 공통)
            hit = next((kind for kind in kinds if not can_write(self.user, key, part, None)
                        and approvals.decision_only(kind, cfg, roles, self.user["role"], incoming, stored)), None)
            if hit:
                ok_parts[part] = approvals.with_list(hit, stored, incoming)
                self._note_conflict(key, part, base, revs)
                continue
            if self._write_blocked(key, part, incoming, stored, refused_in):
                continue
            if key == "projectUsers":
                incoming = UserStore.sanitize_user_row(self.user, part, incoming, stored, self.pid)
                if isinstance(incoming, str):   # 막은 까닭
                    self.blocked.append(f"{key}[{part}]" + (f" ({incoming[6:]})" if incoming.startswith("BLOCK:") else ""))
                    continue
            # 행 단위 규칙: 자기 등록만 지우기 · 남의 회의는 내 Action Item 만 · 남의 글은 댓글만 … — 남의 행은 서버 값 그대로
            incoming, reverted = row_filter(key, self.user, incoming, stored)
            if reverted:
                self.blocked.append(f"{key}[{part}] (남의 항목 {reverted}건은 그대로 둠)")
            # 승인 확인: 승인이 필요한 사람이 승인 없이 승인된 값으로 바꾸지 못함 (승인자 본인은 바로 = 직접 처리)
            if any(approvals.gate(kind, cfg, roles, self.user["role"], incoming, stored) for kind in kinds):
                self.blocked.append(f"{key}[{part}] (승인 필요)")
                continue
            for kind in marks:   # 승인된 기준선이 Task 에 적어 둔 일정 · 가중치는 저장본 그대로
                incoming, kept = approvals.keep_marks(kind, cfg, roles, self.user["role"], can_write(self.user, "projectConfig", "*", None),
                                                      incoming, stored, value)
                if kept:
                    self.blocked.append(f"{key}[{part}] (승인된 기준선 값 {kept}건은 그대로 둠)")
            if same_rows(incoming, stored):   # 되돌리고 나니 바뀐 것이 없음 (순서만 다른 것도 같게)
                continue
            self._note_conflict(key, part, base, revs)
            ok_parts[part] = self_stamp(key, self.user, incoming, stored)
        # 담당 밖으로 옮긴 행이 있으면 빠지는 쪽도 저장하지 않음 (옮겨 간 쪽이 거절되어 행이 사라지지 않게)
        for part in moved_out(refused_in, {p: server_parts.get(p) for p in ok_parts}):
            ok_parts.pop(part, None)
            self.blocked.append(f"{key}[{part}] (담당 밖으로 옮긴 행)")
        self._check_patches(key, change.get("patch") or {}, server_parts, ok_parts)
        if ok_parts:
            self.accepted[key] = ok_parts

    def _scope_blocked(self, key, part, incoming, stored, cfg):
        """보는 범위 밖의 행 · WBS 상위 레벨을 고치려는 저장인가"""
        user = self.user
        # 보는 범위 밖의 행(회의 · 주간보고)을 ID 로 덮어쓰지 못하게
        if key in ("meetingsData", "weeklyReportsData") and isinstance(stored, dict) and not sees_all(user, cfg) \
                and not row_visible(key, stored, user):
            self.blocked.append(f"{key}[{part}]")
            return True
        # WBS 상위 레벨(1 ~ N) 행의 추가 · 삭제 · 이름 · (수동) 가중치는 PM 만 — 일정은 하위에서 계산되어 보지 않음
        if key == "wbsData" and allows(user["role"], "upperLock") and not (user["role"] == "LEAD" and cfg.get("leadUpperEdit")):
            upper = to_int(cfg.get("upperLevel")) or PERM["upperLevel"]
            if upper_changed(incoming if isinstance(incoming, list) else [], stored or [], upper, cfg.get("wbsWeightMode") == "MANUAL"):
                self.blocked.append(f"{key}[{part}] (상위 레벨)")
                return True
        return False

    def _write_blocked(self, key, part, incoming, stored, refused_in):
        """쓸 권한이 없는 저장인가 (거절한 값은 refused_in 에 — 옮긴 행 확인용)"""
        scope = DATASETS[key]["scope"]
        row = incoming if isinstance(incoming, dict) else stored
        if not can_write(self.user, key, part, row if isinstance(row, dict) else None):
            self.blocked.append(f"{key}[{part}]")
            refused_in[part] = incoming
            return True
        # 주간보고: 다른 서브시스템 보고서로 바꿔 쓰기 방지 / 할 일: 다른 사람 항목을 내 것으로 덮어쓰기 방지
        if scope in ("weekly", "personal") and isinstance(stored, dict) and not can_write(self.user, key, part, stored):
            self.blocked.append(f"{key}[{part}]")
            return True
        return False

    def _note_conflict(self, key, part, base, revs):
        """내가 읽은 뒤 다른 사람이 먼저 저장했으면 적어 둠"""
        now = revs.get(part) or {}
        if int(base.get(part, 0) or 0) != int(now.get("rev", 0)) and not self.force:
            self.conflicts.append({"key": key, "part": part, "by": now.get("by", ""), "at": now.get("at", "")})

    def _check_patches(self, key, patches, server_parts, ok_parts):
        """허용 칸만 고치는 역할(멤버: WBS 실적 · 상태 칸) — 체크아웃 · 파티션 버전 없이 행 단위로 반영"""
        user = self.user
        whole = DATASETS[key]["part"] is None   # 통째 자료(투입 인력): 행마다 담당 확인은 apply_patch
        for part, items in patches.items():
            stored = server_parts.get(part)
            mine = whole or (allows(user["role"], "subsystemOwn") and owns(user.get("subsystem"), part))
            if part in ok_parts or not field_only(user["role"], key) or not mine or not isinstance(stored, list):
                self.blocked.append(f"{key}[{part}]")
                continue
            rows, conflicts, refused = apply_patch(key, user, stored, items, now_str())
            self.row_conflicts += [dict(item, key=key, part=part) for item in conflicts]
            self.row_refused += [dict(item, key=key, part=part) for item in refused]
            if refused:
                self.blocked.append(f"{key}[{part}] ({len(refused)}행: 담당 Task · 허용 칸 아님)")
            if rows != stored:
                ok_parts[part] = rows

    # ---- 2) 합쳐서 쓰기 ----
    def _next_rev(self, revs, part):
        return {"rev": int((revs.get(part) or {}).get("rev", 0)) + 1, "by": self.who, "at": now_str()}

    def write(self, key: str, ok_parts) -> None:
        cur, user, pid = self.cur, self.user, self.pid
        value, revs = self.current[key]
        for part, rows in ok_parts.items():   # 진척률 보정은 바뀐 파티션만 (나머지 행은 저장본 그대로 — 캐시 객체를 고치지 않음)
            if isinstance(rows, list):
                ok_parts[part] = clamp_progress(key, [dict(row) if isinstance(row, dict) else row for row in rows])
        merged = merge_parts(key, value, ok_parts)
        self.events += audit_diff(key, value, merged, pid)
        if key in history.KEYS:   # 변경 이력: 바뀌기 전 행 (주간보고 스냅샷은 이것으로 그 시각의 목록을 다시 만듦)
            self.history_rows += history.changes(key, value if isinstance(value, list) else [], merged if isinstance(merged, list) else [],
                                                 now_str(), user.get("name") or user["empNo"])
        for part in ok_parts:
            revs[part] = self._next_rev(revs, part)
        if DatasetIo.parted(key):   # 바뀐 파티션 줄만 씀 (나머지 서브시스템 · 행은 그대로)
            parts = split_parts(key, merged) if isinstance(merged, list) else {}
            DatasetIo.write_parts(cur, dkey(pid, key), {part: parts.get(part) for part in ok_parts}, revs, self.who)
        else:
            DatasetIo.write_dataset(cur, dkey(pid, key), merged, revs, self.who)
        stored, _ = self._view(key)   # 본문을 뗀 머리 (본문 자료) — 다음 읽기도 이 캐시를 씀
        data, out_revs = own_rows(key, DatasetIo.public_value(key, DatasetIo.lite_view(key, stored)), revs, user, pid)
        cfg = self._view("projectConfig")[0] or {}
        deps = self._view("dependencyData")[0] if key == "wbsData" else None
        self.out_data[key], self.out_revs[key] = scope_view(key, data, out_revs, user, cfg, deps)
        if key == "projectConfig" and isinstance(merged, dict) and merged.get("projectName"):
            cur.execute("UPDATE TB_PROJECT SET PROJECT_NAME = ? WHERE PROJECT_ID = ?", (str(merged["projectName"]), pid))

    def write_history(self):
        """변경 이력 — 이력이 붙은 서브시스템만 씀"""
        if not self.history_rows:
            return
        rows, revs = self._view("historyData")
        rows, revs = (rows if isinstance(rows, list) else []) + self.history_rows, dict(revs or {})
        touched = {row["system"] for row in self.history_rows}
        for part in touched:
            revs[part] = self._next_rev(revs, part)
        parts = split_parts("historyData", rows)
        DatasetIo.write_parts(self.cur, dkey(self.pid, "historyData"), {part: parts.get(part) for part in touched}, revs, self.who)
        rows, revs = self._view("historyData")
        self.out_data["historyData"], self.out_revs["historyData"] = scope_view(
            "historyData", rows, revs, self.user, self._view("projectConfig")[0] or {})

    def result(self) -> dict:
        return {"ok": True, "data": self.out_data, "revs": self.out_revs, "blocked": self.blocked, "audit": self.events,
                "rowConflicts": self.row_conflicts, "rowRefused": self.row_refused,
                "message": f"저장 완료 ({', '.join(self.out_data.keys()) or '변경 없음'})"}

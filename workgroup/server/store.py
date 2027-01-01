# -*- coding: utf-8 -*-
"""[IOSTAR-PM 서버] 자료 읽기 · 저장 (권한 → 규칙 → 충돌 → 합치기 → 쓰기 순서) — 화면 쪽 LocalBackend 와 같은 순서"""
from __future__ import annotations

from dataclasses import dataclass, field
from functools import partial
from typing import Any, Callable, Iterable

from . import approvals, db, history, week_actual
from .settings import BODY_FIELDS, DATASETS, DB_LOCK, DEFAULT_PROJECT, READ_NO_LOCK
from .common import AuthError, dkey, now_dt, to_int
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

# 「본인 것인가」로 거르는 자료 — 읽기 결과를 기억할 때 사람(멤버 ID)마다 따로 (load 의 who)
OWN_KEYS = ("todosData", "staffingData", "meetingsData")


class Store:
    @classmethod
    def body_rows(cls, key: str, ids: Iterable | None, pid: str = DEFAULT_PROJECT, user: dict | None = None) -> Any:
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
                    value, _ = scope_view(
                        key, value, {}, user, DatasetIo.read_view(cur, dkey(pid, "projectConfig"))[0] or {}
                    )
                rows = [x for x in (value or []) if isinstance(x, dict) and str(x.get("id", "")) in want]
                return DatasetIo.with_bodies(cur, dkey(pid, key), rows)
            finally:
                conn.close()

    @classmethod
    def fill_lite(cls, data: Any, pid: str = DEFAULT_PROJECT) -> Any:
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
                    data[base] = [
                        {k: v for k, v in x.items() if k != "_lite"} if isinstance(x, dict) else x for x in full
                    ]
            finally:
                conn.close()
        return data

    @classmethod
    def load(
        cls, keys: Iterable[str] | None = None, pid: str = DEFAULT_PROJECT, user: dict | None = None, full: bool = False
    ) -> tuple:
        """full=True: 본문까지 (프로젝트 내보내기 · 서버 안 쓰임). 아니면 본문 자료는 머리만(_lite)"""
        keys = [k for k in (keys or DATASETS.keys()) if k in DATASETS]
        data, revs = {}, {}
        with READ_NO_LOCK:   # 읽기만: 전역 잠금 없이 (WAL — 쓰는 중에도 읽기를 막지 않음)
            conn = db.connect()
            conn.execute("BEGIN")   # 한 번에 본 모습 (여러 자료를 읽는 동안 저장이 끼어도 섞이지 않음) — 닫을 때 되돌림
            try:
                cur = conn.cursor()
                cfg = DatasetIo.read_view(cur, dkey(pid, "projectConfig"))[0] or {}
                deps = (
                    DatasetIo.read_view(cur, dkey(pid, "dependencyData"))[0]
                    if "wbsData" in keys and user and not sees_all(user, cfg)
                    else None
                )
                u = user or {}
                for k in keys:
                    value, r = DatasetIo.read_view(cur, dkey(pid, k))
                    # 같은 자료 · 같은 보기 조건이면 앞 사람이 만든 결과를 그대로 (대형: 동시 로그인 때 사람마다 다시 거르지 않게)
                    #  본인 것인지 보는 자료는 멤버 ID 까지 — 회의는 예전 자료의 이름 글자도 보므로 이름도 (이름만으로는 같은 이름의 다른 사람과 섞임)
                    who = (
                        u.get("role"),
                        u.get("subsystem"),
                        u.get("empNo") if k in OWN_KEYS else "",
                        u.get("name") if k == "meetingsData" else "",
                    )
                    value, r = DatasetIo.memo(
                        ("own", pid, k) + who, (value, r), partial(own_rows, k, value, r, user, pid)
                    )
                    if user:
                        view = cfg.get("viewAllSubsystems") is not False
                        value, r = DatasetIo.memo(
                            ("scope", pid, k, view) + who,
                            (value, r, deps),
                            partial(scope_view, k, value, r, user, cfg, deps),
                        )
                    if k in BODY_FIELDS and isinstance(value, list):
                        value = (
                            DatasetIo.with_bodies(cur, dkey(pid, k), value)
                            if full
                            else DatasetIo.memo(("lite", k), (value,), partial(DatasetIo.lite_view, k, value))
                        )
                    if value is not None:
                        data[k] = DatasetIo.memo(("pub", k), (value,), partial(DatasetIo.public_value, k, value))
                    revs[k] = r
            finally:
                conn.close()
        return data, revs

    @classmethod
    def save(
        cls, user: dict, changes: dict, force: bool = False, pid: str = DEFAULT_PROJECT, guard: Callable | None = None
    ) -> dict:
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
                job.write_actuals()
                MirrorWriter.write(
                    cur, job.accepted.keys(), pid, {key: set(parts) for key, parts in job.accepted.items()}
                )
                conn.commit()
                return job.result()
            finally:
                conn.close()


@dataclass
class KeyCheck:
    """저장 확인 중인 자료 하나 (자료마다 한 번 만들어 파티션들이 함께 씀)"""
    key: str
    value: Any          # 저장된 값 전체
    revs: dict          # 저장된 버전표 (고칠 수 있는 사본)
    base: dict          # 화면이 읽었던 버전
    kinds: list         # 이 자료에 걸린 승인 대상
    marks: list         # 다른 자료의 승인된 값을 적어 둔 칸
    cfg: dict
    roles: list
    stored: dict        # 파티션 → 저장된 값
    ok: dict = field(default_factory=dict)        # 파티션 → 저장할 값
    refused: dict = field(default_factory=dict)   # 파티션 → 권한이 없어 받지 않은 값


class SaveJob:
    """저장 요청 하나: check(자료 묶음마다 받을 파티션을 가림) → write(합쳐서 씀) → write_history → result"""

    def __init__(self, cur: db.Cursor, user: dict, pid: str, force: bool) -> None:
        self.cur, self.user, self.pid, self.force = cur, user, pid, force
        self.who = f"{user.get('name', '')}({user['empNo']})"
        # 저장 시각 하나 — 그 프로젝트의 시간대로 (화면 DayUtil 과 같음: 보고서의 작성 완료 시각과 견주므로)
        self.now = now_dt(str((self._view("projectConfig")[0] or {}).get("timezone") or "").strip())
        self.at = self.now.strftime("%Y-%m-%d %H:%M:%S")
        self.current: dict = {}         # key → (저장본, 버전표)
        self.accepted: dict = {}        # key → {part: 받을 값}
        self.blocked: list = []
        self.conflicts: list = []
        self.row_conflicts: list = []
        self.row_refused: list = []
        self.out_data: dict = {}
        self.out_revs: dict = {}
        self.events: list = []
        self.history_rows: list = []

    def _view(self, key: str) -> tuple:
        """저장본은 읽기 캐시에서 (다시 풀지 않음) — 고치지 않고 새 목록 · 새 행으로만 다룸"""
        return DatasetIo.read_view(self.cur, dkey(self.pid, key))

    # ---- 1) 받을 것 가리기 ----
    def _key_check(self, key: str, change: dict) -> KeyCheck:
        """자료 하나를 확인할 때 쓰는 값 모으기"""
        value, revs = self._view(key)
        revs = dict(revs or {})   # 버전표는 복사해서 고침
        self.current[key] = (value, revs)
        kinds = approvals.kinds_of(key)   # 이 자료에 걸린 승인 대상 (core/approvals.js)
        marks = approvals.marks_of(key)
        cfg = (
            (self._view("projectConfig")[0] or {})
            if kinds or key in ("wbsData", "meetingsData", "weeklyReportsData")
            else {}
        )
        roles = (
            approvals.member_roles(self._view("projectUsers")[0], self.pid, normalize_role) if kinds or marks else []
        )
        return KeyCheck(
            key=key,
            value=value,
            revs=revs,
            base=change.get("base") or {},
            kinds=kinds,
            marks=marks,
            cfg=cfg,
            roles=roles,
            stored=split_parts(key, value) if value is not None else {},
        )

    def check(self, key: str, change: dict) -> None:
        kc = self._key_check(key, change)
        for part, incoming in (change.get("parts") or {}).items():
            self._check_part(kc, part, incoming)
        # 담당 밖으로 옮긴 행이 있으면 빠지는 쪽도 저장하지 않음 (옮겨 간 쪽이 거절되어 행이 사라지지 않게)
        for part in moved_out(kc.refused, {p: kc.stored.get(p) for p in kc.ok}):
            kc.ok.pop(part, None)
            self.blocked.append(f"{key}[{part}] (담당 밖으로 옮긴 행)")
        self._check_patches(key, change.get("patch") or {}, kc.stored, kc.ok)
        if kc.ok:
            self.accepted[key] = kc.ok

    def _check_part(self, kc: KeyCheck, part: str, incoming: Any) -> None:
        """파티션 하나: 보는 범위 → 승인자의 결정 → 권한 → 행 규칙 · 승인 확인 → 충돌 → 표시"""
        key, stored = kc.key, kc.stored.get(part)
        if isinstance(incoming, list):
            incoming = [x for x in incoming if not (isinstance(x, dict) and x.get("_ref"))]   # 보기용 요약 행은 저장하지 않음
        if self._scope_blocked(key, part, incoming, stored, kc.cfg):
            return
        # 자료를 고칠 권한이 없는 승인자(고객 PMO): 승인 · 반려 · 승인 취소만 받고 그 밖은 서버 값 그대로 (승인 공통)
        hit = next((kind for kind in kc.kinds if not can_write(self.user, key, part, None)
                    and approvals.decision_only(kind, kc.cfg, kc.roles, self.user["role"], incoming, stored)), None)
        if hit:
            kc.ok[part] = approvals.with_list(hit, stored, incoming)
            self._note_conflict(key, part, kc.base, kc.revs)
            return
        if self._write_blocked(key, part, incoming, stored, kc.refused):
            return
        passed, incoming = self._apply_row_rules(kc, part, incoming, stored)
        if passed:
            incoming = self._keep_confirmed(key, part, incoming, stored)
        if not passed or same_rows(incoming, stored):   # 되돌리고 나니 바뀐 것이 없음 (순서만 다른 것도 같게)
            return
        self._note_conflict(key, part, kc.base, kc.revs)
        kc.ok[part] = self_stamp(key, self.user, incoming, stored, self.at)

    def _this_week(self) -> str:
        """오늘이 든 주의 마지막 날"""
        cfg = self._view("projectConfig")[0] or {}
        return week_actual.week_end(self.now.date(), to_int(cfg.get("weekStartDay"), 1))

    def _keep_confirmed(self, key: str, part: str, incoming: Any, stored: Any) -> Any:
        """실적 확정: 확정한 주의 실적은 저장본 그대로 (저장본의 확정 기준 — 같은 저장에서 확정하면 이번 값까지 받음)"""
        if not isinstance(incoming, list):
            return incoming
        if key == "actualsData":
            return week_actual.guard(incoming, stored, (self.at, self.user.get("name") or self.user["empNo"]))
        if key != "wbsData":
            return incoming
        mine = self._view("actualsData")[0] or []
        rows = [r for r in mine if isinstance(r, dict) and str(r.get("system") or "") == part]
        week = self._this_week()
        if not week_actual.covers(week_actual.through(rows), week):
            return incoming
        incoming, kept = week_actual.keep(incoming, self._view("wbsData")[0], mine, week)
        if kept:
            self.blocked.append(f"{key}[{part}] (확정한 실적 {kept}건은 그대로 둠)")
        return incoming

    def _apply_row_rules(self, kc: KeyCheck, part: str, incoming: Any, stored: Any) -> tuple:
        """멤버 칸 · 행 단위 규칙 · 승인 → (저장해도 되는가, 받을 값)"""
        key, role = kc.key, self.user["role"]
        if key == "projectUsers":
            incoming = UserStore.sanitize_user_row(self.user, part, incoming, stored, self.pid)
            if isinstance(incoming, str):   # 막은 까닭
                self.blocked.append(f"{key}[{part}]" + (f" ({incoming[6:]})" if incoming.startswith("BLOCK:") else ""))
                return False, None
        # 행 단위 규칙: 자기 등록만 지우기 · 남의 회의는 내 Action Item 만 · 남의 글은 댓글만 … — 남의 행은 서버 값 그대로
        incoming, reverted = row_filter(key, self.user, incoming, stored)
        if reverted:
            self.blocked.append(f"{key}[{part}] (남의 항목 {reverted}건은 그대로 둠)")
        # 승인 확인: 승인이 필요한 사람이 승인 없이 승인된 값으로 바꾸지 못함 (승인자 본인은 바로 = 직접 처리)
        if any(approvals.gate(kind, kc.cfg, kc.roles, role, incoming, stored) for kind in kc.kinds):
            self.blocked.append(f"{key}[{part}] (승인 필요)")
            return False, None
        for kind in kc.marks:  # 승인된 기준선이 Task 에 적어 둔 일정 · 가중치는 저장본 그대로
            incoming, kept = approvals.keep_marks(
                kind,
                kc.cfg,
                kc.roles,
                role,
                can_write(self.user, "projectConfig", "*", None),
                incoming,
                stored,
                kc.value,
            )
            if kept:
                self.blocked.append(f"{key}[{part}] (승인된 기준선 값 {kept}건은 그대로 둠)")
        return True, incoming

    def _scope_blocked(self, key: str, part: str | None, incoming: Any, stored: Any, cfg: dict) -> bool:
        """보는 범위 밖의 행 · WBS 상위 레벨을 고치려는 저장인가"""
        user = self.user
        # 보는 범위 밖의 행(회의 · 주간보고)을 ID 로 덮어쓰지 못하게
        if key in ("meetingsData", "weeklyReportsData") and isinstance(stored, dict) and not sees_all(user, cfg) \
                and not row_visible(key, stored, user):
            self.blocked.append(f"{key}[{part}]")
            return True
        # WBS 상위 레벨(1 ~ N) 행의 추가 · 삭제 · 이름 · (수동) 가중치는 PM 만 — 일정은 하위에서 계산되어 보지 않음
        if (
            key == "wbsData"
            and allows(user["role"], "upperLock")
            and not (user["role"] == "LEAD" and cfg.get("leadUpperEdit"))
        ):
            upper = to_int(cfg.get("upperLevel")) or PERM["upperLevel"]
            if upper_changed(
                incoming if isinstance(incoming, list) else [],
                stored or [],
                upper,
                cfg.get("wbsWeightMode") == "MANUAL",
            ):
                self.blocked.append(f"{key}[{part}] (상위 레벨)")
                return True
        return False

    def _write_blocked(self, key: str, part: str | None, incoming: Any, stored: Any, refused_in: dict) -> bool:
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

    def _note_conflict(self, key: str, part: str | None, base: dict, revs: dict) -> None:
        """내가 읽은 뒤 다른 사람이 먼저 저장했으면 적어 둠"""
        now = revs.get(part) or {}
        if to_int(base.get(part)) != int(now.get("rev", 0)) and not self.force:
            self.conflicts.append({"key": key, "part": part, "by": now.get("by", ""), "at": now.get("at", "")})

    def _check_patches(self, key: str, patches: dict, server_parts: dict, ok_parts: dict) -> None:
        """허용 칸만 고치는 역할(멤버: WBS 실적 · 상태 칸) — 체크아웃 · 파티션 버전 없이 행 단위로 반영"""
        user = self.user
        whole = DATASETS[key]["part"] is None   # 통째 자료(투입 인력): 행마다 담당 확인은 apply_patch
        for part, items in patches.items():
            stored = server_parts.get(part)
            mine = whole or (allows(user["role"], "subsystemOwn") and owns(user.get("subsystem"), part))
            if part in ok_parts or not field_only(user["role"], key) or not mine or not isinstance(stored, list):
                self.blocked.append(f"{key}[{part}]")
                continue
            rows, conflicts, refused = apply_patch(key, user, stored, items, self.at)
            rows = self._keep_confirmed(key, part, rows, stored)
            self.row_conflicts += [dict(item, key=key, part=part) for item in conflicts]
            self.row_refused += [dict(item, key=key, part=part) for item in refused]
            if refused:
                self.blocked.append(f"{key}[{part}] ({len(refused)}행: 담당 Task · 허용 칸 아님)")
            if rows != stored:
                ok_parts[part] = rows

    # ---- 2) 합쳐서 쓰기 ----
    def _next_rev(self, revs: dict, part: str | None) -> dict:
        return {"rev": int((revs.get(part) or {}).get("rev", 0)) + 1, "by": self.who, "at": self.at}

    def write(self, key: str, ok_parts: dict) -> None:
        cur, user, pid = self.cur, self.user, self.pid
        value, revs = self.current[key]
        for part, rows in ok_parts.items():   # 진척률 보정은 바뀐 파티션만 (나머지 행은 저장본 그대로 — 캐시 객체를 고치지 않음)
            if isinstance(rows, list):
                ok_parts[part] = clamp_progress(key, [dict(row) if isinstance(row, dict) else row for row in rows])
        merged = merge_parts(key, value, ok_parts)
        self.events += audit_diff(key, value, merged, pid)
        if key in history.KEYS:  # 변경 이력: 바뀌기 전 행 (주간보고 스냅샷은 이것으로 그 시각의 목록을 다시 만듦)
            self.history_rows += history.changes(
                key,
                value if isinstance(value, list) else [],
                merged if isinstance(merged, list) else [],
                self.at,
                user.get("name") or user["empNo"],
            )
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
            cur.execute(
                "UPDATE TB_PROJECT SET PROJECT_NAME = ? WHERE PROJECT_ID = ?", (str(merged["projectName"]), pid)
            )

    def write_history(self) -> None:
        """변경 이력 — 이력이 붙은 서브시스템만 씀"""
        if not self.history_rows:
            return
        rows, revs = self._view("historyData")
        rows, revs = (rows if isinstance(rows, list) else []) + self.history_rows, dict(revs or {})
        touched = {row["system"] for row in self.history_rows}
        for part in touched:
            revs[part] = self._next_rev(revs, part)
        parts = split_parts("historyData", rows)
        DatasetIo.write_parts(
            self.cur, dkey(self.pid, "historyData"), {part: parts.get(part) for part in touched}, revs, self.who
        )
        rows, revs = self._view("historyData")
        self.out_data["historyData"], self.out_revs["historyData"] = scope_view(
            "historyData", rows, revs, self.user, self._view("projectConfig")[0] or {})

    def write_actuals(self) -> None:
        """주별 실적 — 이번 주에 바뀐 실적을 남김 (화면 LocalBackend.save ⑦-1 과 같음)"""
        changed = self.accepted.get("wbsData")
        if not changed:
            return
        rows, revs = self._view("actualsData")
        rows, touched = week_actual.record(
            self._view("wbsData")[0],
            rows,
            list(changed),
            self._this_week(),
            (self.at, self.user.get("name") or self.user["empNo"]),
        )
        if not touched:
            return
        revs = dict(revs or {})
        for part in touched:
            revs[part] = self._next_rev(revs, part)
        parts = split_parts("actualsData", rows)
        DatasetIo.write_parts(
            self.cur, dkey(self.pid, "actualsData"), {part: parts.get(part) for part in touched}, revs, self.who
        )
        self.out_data["actualsData"], self.out_revs["actualsData"] = self._view("actualsData")

    def result(self) -> dict:
        return {"ok": True, "data": self.out_data, "revs": self.out_revs, "blocked": self.blocked, "audit": self.events,
                "rowConflicts": self.row_conflicts, "rowRefused": self.row_refused,
                "message": f"저장 완료 ({', '.join(self.out_data.keys()) or '변경 없음'})"}

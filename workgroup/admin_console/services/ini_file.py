# -*- coding: utf-8 -*-
"""
app.ini 읽기 · 쓰기.

파이썬 기본 configparser 는 저장할 때 설명 줄(; ...)을 지워 버리므로 쓰지 않습니다.
여기서는 파일을 줄 단위로 읽고, 값이 바뀐 줄만 고쳐 씁니다 → 설명 · 순서가 그대로 남습니다.
"""
from dataclasses import dataclass, field
from pathlib import Path


@dataclass
class IniSetting:
    """설정 한 줄 (예: [server] 의 port=8080)"""
    section: str
    key: str
    value: str
    description: str = ""   # 이 줄 바로 위의 ; 설명 줄들


@dataclass
class IniSection:
    name: str
    description: str = ""                       # [이름] 바로 아래의 ; 설명 줄들
    settings: list = field(default_factory=list)  # IniSetting 목록 (파일 순서대로)


def _comment_text(line: str) -> str:
    return line.strip().lstrip(";").strip()


def read_ini(path: Path) -> list:
    """app.ini 를 읽어 IniSection 목록으로 돌려줌 (파일 순서대로)"""
    sections = []
    current = None
    pending_comments = []
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if line.startswith(";"):
            pending_comments.append(_comment_text(line))
            continue
        if not line:
            continue
        if line.startswith("[") and line.endswith("]"):
            current = IniSection(name=line[1:-1].strip())
            sections.append(current)
            pending_comments = []
            continue
        if "=" in line and current is not None:
            key, value = line.split("=", 1)
            # 구역 머리 바로 아래 설명은 첫 설정의 설명이 아니라 구역 설명으로 볼 수도 있지만,
            # app.ini 는 대부분 "설명 → 값" 순서이므로 바로 위 설명을 그 값의 설명으로 둠
            current.settings.append(IniSetting(current.name, key.strip(), value.strip(), "\n".join(pending_comments)))
            pending_comments = []
    return sections


def read_ini_values(path: Path) -> dict:
    """{(구역, 키): 값} 꼴로 읽기 — 값 하나만 필요할 때"""
    return {(s.section, s.key): s.value for sec in read_ini(path) for s in sec.settings}


def write_ini_values(path: Path, changes: dict) -> list:
    """
    changes = {(구역, 키): 새 값}. 바뀐 줄만 고쳐 씀.
    파일에 없는 키는 그 구역 맨 끝에 새 줄로 더함. 실제로 바뀐 (구역, 키) 목록을 돌려줌.
    """
    lines = path.read_text(encoding="utf-8").splitlines()
    remaining = dict(changes)
    changed = []
    section = None
    section_last_line = {}   # 구역마다 마지막 값 줄 번호 (새 키를 넣을 자리)
    for index, raw_line in enumerate(lines):
        line = raw_line.strip()
        if line.startswith("[") and line.endswith("]"):
            section = line[1:-1].strip()
            section_last_line[section] = index
            continue
        if not line or line.startswith(";") or "=" not in line or section is None:
            continue
        section_last_line[section] = index
        key, old_value = (part.strip() for part in line.split("=", 1))
        if (section, key) in remaining:
            new_value = str(remaining.pop((section, key))).strip()
            if new_value != old_value:
                lines[index] = f"{key}={new_value}"
                changed.append((section, key))
    # 파일에 없던 키: 뒤쪽 구역부터 넣어야 앞쪽 줄 번호가 밀리지 않음
    for (section_name, key), value in sorted(
        remaining.items(), key=lambda item: -section_last_line.get(item[0][0], len(lines))
    ):
        insert_at = section_last_line.get(section_name)
        if insert_at is None:
            lines += ["", f"[{section_name}]", f"{key}={value}"]
        else:
            lines.insert(insert_at + 1, f"{key}={value}")
        changed.append((section_name, key))
    if changed:
        path.write_text("\n".join(lines) + "\n", encoding="utf-8")
    return changed

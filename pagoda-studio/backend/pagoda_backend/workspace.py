"""Read a Robot Framework workspace: suites, test cases and the area each belongs to.

A workspace is any folder that holds `.robot` files, for example the
te_task_tomtomo repository with its api-automation, web-automation and
android-automation projects.
"""
from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field
from pathlib import Path

from robot.api import get_model
from robot.parsing.model.blocks import TestCase
from robot.parsing.model.statements import Documentation, Tags, TestTags

AREAS = ("api", "web", "mobile")
SKIP_DIRS = {".git", ".venv", "venv", "node_modules", "results", "__pycache__", ".idea", ".vscode"}

# Signals used to place a suite in an area, strongest first.
_ID_PREFIX = {"TC-API": "api", "TC-WEB": "web", "TC-MOB": "mobile"}
_TAG_AREA = {"api": "api", "web": "web", "android": "mobile", "ios": "mobile", "mobile": "mobile"}
_DIR_AREA = (
    ("api", "api"),
    ("web", "web"),
    ("android", "mobile"),
    ("ios", "mobile"),
    ("mobile", "mobile"),
)
_TC_ID = re.compile(r"^(TC-[A-Z]+-\d+)\b")


@dataclass
class TestCaseInfo:
    id: str | None
    name: str
    tags: list[str]
    documentation: str
    line: int


@dataclass
class SuiteInfo:
    path: str  # relative to the workspace root, POSIX style
    name: str
    area: str | None
    documentation: str
    tags: list[str]
    tests: list[TestCaseInfo] = field(default_factory=list)


def _iter_robot_files(root: Path):
    for path in sorted(root.rglob("*.robot")):
        if any(part in SKIP_DIRS for part in path.relative_to(root).parts[:-1]):
            continue
        yield path


def _detect_area(rel_path: Path, suite_tags: list[str], tests: list[TestCaseInfo]) -> str | None:
    for test in tests:
        if test.id:
            prefix = test.id.rsplit("-", 1)[0]
            if prefix in _ID_PREFIX:
                return _ID_PREFIX[prefix]
    for tag in suite_tags:
        if tag.lower() in _TAG_AREA:
            return _TAG_AREA[tag.lower()]
    for part in (p.lower() for p in rel_path.parts[:-1]):
        for needle, area in _DIR_AREA:
            if needle in part:
                return area
    return None


def parse_suite(root: Path, path: Path) -> SuiteInfo:
    model = get_model(str(path))
    suite_doc = ""
    suite_tags: list[str] = []
    tests: list[TestCaseInfo] = []
    for section in model.sections:
        for item in section.body:
            if isinstance(item, Documentation):
                suite_doc = item.value
            elif isinstance(item, TestTags):
                suite_tags = list(item.values)
            elif isinstance(item, TestCase):
                doc, tags = "", []
                for stmt in item.body:
                    if isinstance(stmt, Documentation):
                        doc = stmt.value
                    elif isinstance(stmt, Tags):
                        tags = list(stmt.values)
                match = _TC_ID.match(item.name)
                tc_id = match.group(1) if match else next((t for t in tags if _TC_ID.match(t)), None)
                tests.append(TestCaseInfo(id=tc_id, name=item.name, tags=tags, documentation=doc, line=item.lineno))
    rel = path.relative_to(root)
    return SuiteInfo(
        path=rel.as_posix(),
        name=path.stem.replace("_", " ").title(),
        area=_detect_area(rel, suite_tags, tests),
        documentation=suite_doc,
        tags=suite_tags,
        tests=tests,
    )


def scan(root: str | Path) -> dict:
    root = Path(root).expanduser().resolve()
    if not root.is_dir():
        raise FileNotFoundError(f"Folder not found: {root}")
    suites, errors = [], []
    for path in _iter_robot_files(root):
        try:
            suites.append(parse_suite(root, path))
        except Exception as exc:  # noqa: BLE001 - one broken file must not hide the rest
            errors.append({"path": path.relative_to(root).as_posix(), "error": str(exc)})
    counts = {area: 0 for area in AREAS}
    counts["other"] = 0
    for suite in suites:
        counts[suite.area or "other"] += len(suite.tests)
    return {
        "root": str(root),
        "name": root.name,
        "suites": [asdict(s) for s in suites],
        "counts": counts,
        "errors": errors,
    }


def read_file(root: str | Path, rel_path: str) -> str:
    root = Path(root).expanduser().resolve()
    target = (root / rel_path).resolve()
    if root not in target.parents:
        raise PermissionError("Path is outside the workspace")
    return target.read_text("utf-8")

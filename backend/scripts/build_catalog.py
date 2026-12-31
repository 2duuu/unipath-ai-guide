"""Build the website's catalog, data/catalog.db, from data/real_programs.json.

Run from backend/: python -m scripts.build_catalog
Contract: docs/decisions/0037-real-programs-in-the-catalog.md, "Details for the build".
"""
import json
import os
import tempfile
from pathlib import Path
from typing import Any, Dict, List

from sqlalchemy import create_engine, insert

from app.db.catalog import CATALOG_PATH, CATALOG_TABLES
from app.db.database import Base, ProgramDB, ProgramDetailDB, UniversityDB
from app.matching.comparison import web_address
from app.quiz.v2.data import is_day, is_valid

SOURCE_PATH = CATALOG_PATH.with_name("real_programs.json")
FIRST_ID = 1000  # the test catalog has the lower ones

UNIVERSITY_KEYS = {"id", "name", "country", "city", "website"}
PROGRAM_KEYS = {"id", "university_id", "name", "degree_level", "field", "facts", "tags"}
SOURCE_KEYS = {"source_url", "excerpt", "retrieved_at", "academic_year"}
REQUIRED_TAGS = {"quiz_field", "specializations"}
TAGS = REQUIRED_TAGS | {"subjects", "activities", "combines"}
FACTS = {
    "teaching_language", "program_page", "city", "application_deadlines", "length_semesters", "semester_fee_eur", "places",
    "bac_profiles", "extra_language", "tuition_eur", "living_costs_eur", "city_population", "language_level", "entrance_exam",
    "state_funded", "scholarship", "dorm", "international_placements", "published_level",
}


def build_catalog(source: Path, target: Path) -> None:
    """Write the catalog to `target`. ValueError if the source breaks a rule; `target` then stays as it was."""
    rows = _rows(_read(source))
    # Built beside the target and moved over it, so that nobody sees half a catalog.
    handle, name = tempfile.mkstemp(dir=target.parent, prefix=".catalog-")
    os.close(handle)
    built = Path(name)
    try:
        engine = create_engine(f"sqlite:///{built}")
        try:
            with engine.begin() as connection:
                Base.metadata.create_all(connection, tables=CATALOG_TABLES)
                for table, items in rows.items():
                    # Every row with the same columns; what is missing stays empty, not the table's default.
                    connection.execute(insert(table), [{**dict.fromkeys(_columns(items)), **item} for item in items])
        finally:
            engine.dispose()
        built.chmod(0o644)
        built.replace(target)
    finally:
        built.unlink(missing_ok=True)


def _columns(items: List[dict]) -> List[str]:
    return list(dict.fromkeys(key for item in items for key in item))


# --- Checks ---


def _read(source: Path) -> Dict[str, List[dict]]:
    data = json.loads(source.read_text(encoding="utf-8"))  # its error is a ValueError
    _check(isinstance(data, dict) and set(data) == {"universities", "programs"}, "The file needs universities and programs only")
    for kind, items in data.items():
        _check(isinstance(items, list) and items and all(isinstance(item, dict) for item in items), f"{kind} must be a list with entries")
    return data


def _check(is_right: bool, problem: str) -> None:
    if not is_right:
        raise ValueError(problem)


def _is_text(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _check_keys(where: str, item: dict, required: set, optional: frozenset = frozenset()) -> None:
    _check(required <= set(item), f"{where}: missing {', '.join(sorted(required - set(item)))}")
    unknown = {str(key) for key in set(item) - required - optional}
    _check(not unknown, f"{where}: unknown {', '.join(sorted(unknown))}")


def _where(kind: str, item: dict) -> str:
    return f"{kind} {item.get('id')} ({item.get('name')})"


def _check_id(where: str, id: Any, used: set) -> None:
    _check(type(id) is int and id >= FIRST_ID, f"{where}: the ID must be a number from {FIRST_ID}")
    _check(id not in used, f"{where}: the ID is used twice")
    used.add(id)


def _rows(data: Dict[str, List[dict]]) -> dict:
    universities, programs, details = [], [], []
    ids, names = set(), set()
    for item in data["universities"]:
        where = _where("University", item)
        _check_keys(where, item, UNIVERSITY_KEYS, frozenset({"type"}))
        _check_id(where, item["id"], ids)
        for key in ("name", "country", "city"):
            _check(_is_text(item[key]), f"{where}: {key} is empty")
        _check(isinstance(item["website"], str) and web_address(item["website"]) is not None, f"{where}: website is not an address")
        _check(item.get("type") in (None, "public", "private"), f"{where}: type must be public or private")
        _check(item["name"] not in names, f"{where}: the name is used twice")
        names.add(item["name"])
        universities.append(dict(item))

    used, taken = set(), set()
    for item in data["programs"]:
        where = _where("Program", item)
        _check_keys(where, item, PROGRAM_KEYS)
        _check_id(where, item["id"], used)
        for key in ("name", "degree_level", "field"):
            _check(_is_text(item[key]), f"{where}: {key} is empty")
        _check(item["university_id"] in ids, f"{where}: its university is not in the file")
        _check((item["university_id"], item["name"]) not in taken, f"{where}: the university has this name twice")
        taken.add((item["university_id"], item["name"]))
        facts, tags = item["facts"], item["tags"]
        _check(isinstance(facts, dict) and isinstance(tags, dict), f"{where}: facts and tags must be objects")
        details += _facts(where, item["id"], facts)
        details += _tags(where, item["id"], tags)
        semesters = facts["length_semesters"]["value"] if "length_semesters" in facts else None
        programs.append({
            **{key: item[key] for key in ("id", "university_id", "name", "degree_level", "field")},
            "language": facts["teaching_language"]["value"],
            "duration_years": semesters // 2 if semesters and semesters % 2 == 0 else None,
        })
    details.sort(key=lambda row: (row["program_id"], row["name"]))
    return {UniversityDB.__table__: universities, ProgramDB.__table__: programs, ProgramDetailDB.__table__: details}


def _facts(where: str, program_id: int, facts: dict) -> List[dict]:
    _check("teaching_language" in facts, f"{where}: missing teaching_language")
    rows = []
    for name, fact in facts.items():
        at = f"{where}, {name}"
        _check(name in FACTS, f"{at}: not a fact")
        _check(isinstance(fact, dict), f"{at}: must be an object")
        _check_keys(at, fact, SOURCE_KEYS | {"value"})
        for key in sorted(SOURCE_KEYS):
            _check(_is_text(fact[key]), f"{at}: {key} is empty")
        _check(web_address(fact["source_url"]) is not None, f"{at}: source_url is not an address")
        _check(is_day(fact["retrieved_at"]), f"{at}: retrieved_at is not a date")
        _check(is_valid(name, fact["value"]), f"{at}: the value has the wrong form")
        rows.append({"program_id": program_id, "name": name, "basis": "official", **fact})
    return rows


def _tags(where: str, program_id: int, tags: dict) -> List[dict]:
    _check(REQUIRED_TAGS <= set(tags), f"{where}: missing {', '.join(sorted(REQUIRED_TAGS - set(tags)))}")
    for name, value in tags.items():
        _check(name in TAGS, f"{where}, {name}: not a tag")
        _check(is_valid(name, value), f"{where}, {name}: the value has the wrong form")
    return [{"program_id": program_id, "name": name, "value": value, "basis": "editorial"} for name, value in tags.items()]


def main() -> None:
    build_catalog(SOURCE_PATH, CATALOG_PATH)
    print(f"Built {CATALOG_PATH} from {SOURCE_PATH.name}")


if __name__ == "__main__":
    main()

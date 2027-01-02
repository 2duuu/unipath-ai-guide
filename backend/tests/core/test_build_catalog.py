"""The website's catalog is built from a file that people can review.

Contract: docs/decisions/0037-real-programs-in-the-catalog.md, "The build" and "The values", and 0042. The
sources here are synthetic. What the tracked files hold is in test_website_catalog.py.
"""
import json
import os
import shutil
import subprocess
import sys

import pytest

from app.db.database import Base
from tests.core.catalog_backend import BACKEND, OLD_CATALOG, BackendCopy, catalog_rows, write_catalog
from tests.core.real_programs import (
    FACT_KEYS, REQUIRED_TAGS, RIGHT, RIGHT_READINGS, RIGHT_TAGS, WRONG, WRONG_COURSE_NAMES, WRONG_READINGS, WRONG_TAGS, courses, deadline,
    fact, source,
)


@pytest.fixture
def build(tmp_path):
    """Writes this source, builds from it, and gives the path of the catalog."""
    # Imported here so that the missing module fails the tests, not their collection.
    from scripts.build_catalog import build_catalog

    def run(data, target=tmp_path / "built" / "catalog.db"):
        file = tmp_path / "source.json"
        file.write_text(data if isinstance(data, str) else json.dumps(data, ensure_ascii=False), encoding="utf-8")
        target.parent.mkdir(exist_ok=True)
        assert build_catalog(file, target) is None
        return target
    return run


def refused(build, tmp_path, data):
    """Builds over an earlier catalog, which must stay as it was. Returns the message."""
    target = tmp_path / "earlier" / "catalog.db"
    target.parent.mkdir()
    write_catalog(target, OLD_CATALOG)
    before = target.read_bytes()
    with pytest.raises(ValueError) as error:
        build(data, target)
    assert target.read_bytes() == before
    assert [path.name for path in target.parent.iterdir()] == ["catalog.db"], "the build left a file behind"
    return str(error.value)


def assert_names(message, program, *facts):
    assert str(program["id"]) in message or program["name"] in message, message
    for name in facts:
        assert name in message, message


# --- What is stored ---


def test_the_universities_and_programs_are_stored(build):
    rows = catalog_rows(build(source()))
    assert [{key: row[key] for key in ("id", "name", "country", "city", "website", "type")} for row in rows["universities"]] == [
        {"type": None, **university} for university in source()["universities"]]
    columns = ("id", "university_id", "name", "field", "degree_level", "language", "duration_years")
    assert [tuple(row[key] for key in columns) for row in rows["programs"]] == [
        (1000, 1000, "Synthetic Engineering", "stem", "bachelor", "English", 3),
        (1002, 1001, "Synthetic Engineering", "stem", "bachelor", "English", None),  # 3.5 years do not fit the column
        (1003, 1001, "Synthetic Studies", "business", "master", "English", None),
    ]
    assert (rows["courses"], rows["admission_criteria"]) == ([], [])


def test_nothing_that_the_file_does_not_say_is_filled_in(build):
    rows = catalog_rows(build(source()))
    said = {
        "universities": {"id", "name", "name_en", "name_ro", "country", "city", "website", "type"},
        "programs": {"id", "university_id", "name", "name_en", "field", "degree_level", "language", "duration_years"},
    }
    for table, columns in said.items():
        for row in rows[table]:
            # An empty list, 0 and False would look like known values. `english_programs` has a default in the table.
            extra = {key: value for key, value in row.items() if key not in columns | {"english_programs"} and value is not None}
            assert extra == {}, (table, row["id"])
            for name in ("name_en", "name_ro"):
                assert row.get(name) in (None, row["name"])


def test_facts_are_official_with_their_source_and_tags_are_ours_without_one(build):
    expected = []
    for program in source()["programs"]:
        for name, given in program["facts"].items():
            expected.append({"program_id": program["id"], "name": name, "basis": "official", **given})
        for name, value in program["tags"].items():
            expected.append({"program_id": program["id"], "name": name, "basis": "editorial", "value": value,
                             **dict.fromkeys(FACT_KEYS - {"value"})})
    expected.sort(key=lambda row: (row["program_id"], row["name"]))
    assert catalog_rows(build(source()))["program_details"] == expected


@pytest.mark.parametrize("name, value", [(name, value) for name, values in RIGHT.items() for value in values],
                         ids=lambda value: value if isinstance(value, str) else json.dumps(value)[:60])
def test_every_form_of_the_contract_is_accepted_and_stored_unchanged(build, name, value):
    data = source()
    data["programs"][2]["facts"][name] = fact(value)
    rows = catalog_rows(build(data))
    [found] = [row["value"] for row in rows["program_details"] if (row["program_id"], row["name"]) == (1003, name)]
    assert json.dumps(found) == json.dumps(value)  # True is not 1
    if name == "teaching_language":
        assert rows["programs"][2]["language"] == value


@pytest.mark.parametrize("name, value", [(name, value) for name, values in RIGHT_TAGS.items() for value in values], ids=json.dumps)
def test_our_reading_of_the_whole_page_is_a_tag(build, name, value):
    data = source()
    data["programs"][2]["tags"][name] = value
    [found] = [row for row in catalog_rows(build(data))["program_details"] if (row["program_id"], row["name"]) == (1003, name)]
    assert found == {"program_id": 1003, "name": name, "value": value, "basis": "editorial", **dict.fromkeys(FACT_KEYS - {"value"})}


@pytest.mark.parametrize("name, value", [(name, value) for name, values in RIGHT_READINGS.items() for value in values], ids=json.dumps)
def test_a_reading_is_ours_and_keeps_its_source(build, name, value):
    data = source()
    data["programs"][2]["readings"] = {name: fact(value, academic_year="2026-2027")}
    [found] = [row for row in catalog_rows(build(data))["program_details"] if (row["program_id"], row["name"]) == (1003, name)]
    assert found == {"program_id": 1003, "name": name, "basis": "editorial", **fact(value, academic_year="2026-2027")}


def test_courses_are_stored_in_their_order_with_an_id_made_from_the_programs(build, tmp_path):
    data = source()
    ten = [f"Course {number}" for number in range(10, 0, -1)]
    data["programs"][0]["courses"] = courses("Statics", "Algebra", "Mecanică și Design")
    data["programs"][2]["courses"] = courses(*ten)
    data["programs"].reverse()  # the place in the file does not change an ID
    data["programs"][0]["readings"] = {"class_size": fact("small")}
    first = build(data, tmp_path / "one" / "catalog.db")
    rows = [
        *[(100001 + place, 1000, name) for place, name in enumerate(["Statics", "Algebra", "Mecanică și Design"])],
        *[(100301 + place, 1003, name) for place, name in enumerate(ten)],
    ]
    assert catalog_rows(first)["courses"] == [
        {"id": id, "program_id": program, "name": name, "year_of_study": None} for id, program, name in rows]
    assert build(data, tmp_path / "two" / "catalog.db").read_bytes() == first.read_bytes()


@pytest.mark.parametrize("semesters, years", [(1, None), (2, 1), (5, None), (8, 4), (14, 7)])
def test_the_years_are_stored_only_for_whole_years(build, semesters, years):
    data = source()
    data["programs"][2]["facts"]["length_semesters"] = fact(semesters)
    assert catalog_rows(build(data))["programs"][2]["duration_years"] == years


def test_an_http_address_and_an_id_of_1000_are_enough(build):
    data = source()
    data["programs"][0]["facts"]["teaching_language"] = fact("English", source_url="http://example.test/page")
    assert [row["id"] for row in catalog_rows(build(data))["programs"]][0] == 1000


def test_the_app_starts_with_a_built_catalog(build, tmp_path):
    copy = BackendCopy(tmp_path / "app")
    build(source(), copy.catalog)
    listed = copy.start_ok("result = client.get('/api/universities').json()['universities']")
    assert {university["name"]: len(university["programs"]) for university in listed} == {"Synthetic Alpha": 1, "Synthetic Beta": 2}


# --- Always the same result ---


def test_two_builds_give_the_same_file(build, tmp_path):
    first = build(source(), tmp_path / "one" / "catalog.db").read_bytes()
    assert build(source(), tmp_path / "two" / "catalog.db").read_bytes() == first


def test_a_build_replaces_everything_in_an_earlier_catalog(build, tmp_path):
    fresh = build(source(), tmp_path / "one" / "catalog.db")
    target = tmp_path / "two" / "catalog.db"
    target.parent.mkdir()
    write_catalog(target, OLD_CATALOG)
    build(source(), target)
    assert catalog_rows(target) == catalog_rows(fresh)
    assert target.read_bytes() == fresh.read_bytes()
    assert b"Synthetic Gamma" not in target.read_bytes()  # only in the earlier one


# --- What the build refuses ---


# Of a fact, a reading or the courses
INCOMPLETE_SOURCE = [
    *[lambda fact, key=key: fact.pop(key) for key in sorted(FACT_KEYS - {"value"})],
    *[lambda fact, key=key, value=value: fact.update({key: value})
      for key in sorted(FACT_KEYS - {"value"}) for value in (None, "", "  ", 2027)],
    *[lambda fact, url=url: fact.update(source_url=url)
      for url in ("www.example.test/fees", "ftp://example.test/fees", "javascript:alert(1)", "https://")],
    *[lambda fact, day=day: fact.update(retrieved_at=day)
      for day in ("2026-02-30", "2026-13-01", "31.12.2026", "2026-12", "20261231", "yesterday")],
    lambda fact: fact.update(note="Synthetic"),
]
WITHOUT_A_VALUE = [lambda fact: fact.pop("value"), lambda fact: fact.update(value=None)]


@pytest.mark.parametrize("change", [*INCOMPLETE_SOURCE, *WITHOUT_A_VALUE])
def test_a_fact_without_a_complete_source_is_refused(build, tmp_path, change):
    data = source()
    program = data["programs"][0]
    change(program["facts"]["tuition_eur"])
    assert_names(refused(build, tmp_path, data), program, "tuition_eur")


@pytest.mark.parametrize("change", [*INCOMPLETE_SOURCE, *WITHOUT_A_VALUE])
def test_a_reading_without_a_complete_source_is_refused(build, tmp_path, change):
    data = source()
    program = data["programs"][0]
    program["readings"] = {"class_size": fact("small"), "theory_practice": fact("balanced")}
    change(program["readings"]["theory_practice"])
    assert_names(refused(build, tmp_path, data), program, "theory_practice")


@pytest.mark.parametrize("name, value", [(name, value) for name, values in WRONG_READINGS.items() for value in values], ids=json.dumps)
def test_a_reading_of_the_wrong_form_is_refused(build, tmp_path, name, value):
    data = source()
    program = data["programs"][2]
    program["readings"] = {name: fact(value)}
    assert_names(refused(build, tmp_path, data), program, name)


@pytest.mark.parametrize("name, value", [
    ("colour", "blue"), ("dorm", True), ("living_costs_eur", 12000), ("teaching_language", "English"),
    ("quiz_field", "engineering"), *[(name, values[0]) for name, values in RIGHT_TAGS.items()],
])
def test_an_unknown_reading_and_a_fact_or_a_tag_as_a_reading_are_refused(build, tmp_path, name, value):
    data = source()
    program = data["programs"][2]
    program["readings"] = {name: fact(value)}
    assert_names(refused(build, tmp_path, data), program, name)


@pytest.mark.parametrize("change", [
    *INCOMPLETE_SOURCE, lambda given: given.pop("names"), lambda given: given.update(value=["Algebra"]),
    *[lambda given, names=names: given.update(names=names) for names in WRONG_COURSE_NAMES],
])
def test_wrong_courses_are_refused(build, tmp_path, change):
    data = source()
    program = data["programs"][2]
    program["courses"] = courses("Algebra", "Logic")
    build(data)  # right before the change, so that the change is the reason
    change(program["courses"])
    assert_names(refused(build, tmp_path, data), program, "courses")


@pytest.mark.parametrize("key, right, wrong", [
    *[("courses", courses("Algebra"), value) for value in (None, [], ["Algebra"], "Algebra")],
    *[("readings", {"class_size": fact("small")}, value) for value in (None, [], "small")],
])
def test_courses_and_readings_of_another_form_are_refused(build, tmp_path, key, right, wrong):
    data = source()
    program = data["programs"][2]
    program[key] = right
    build(data)
    program[key] = wrong
    assert_names(refused(build, tmp_path, data), program, key)


@pytest.mark.parametrize("name, value", [(name, value) for name, values in WRONG.items() for value in values],
                         ids=lambda value: value if isinstance(value, str) else json.dumps(value)[:60])
def test_a_value_of_the_wrong_form_is_refused(build, tmp_path, name, value):
    data = source()
    program = data["programs"][2]
    program["facts"][name] = fact(value)
    assert_names(refused(build, tmp_path, data), program, name)


def test_a_program_without_a_teaching_language_is_refused(build, tmp_path):
    data = source()
    program = data["programs"][0]
    del program["facts"]["teaching_language"]
    assert_names(refused(build, tmp_path, data), program, "teaching_language")


@pytest.mark.parametrize("name, value", [
    ("tuition", {"eu_eea": 1}), ("deadline", "2027-05-01"), ("Tuition_eur", {"eu_eea": 1}),
    ("quiz_field", "engineering"), ("specializations", ["software"]),  # tags
    *[(name, values[0]) for name, values in [*RIGHT_TAGS.items(), *RIGHT_READINGS.items()]],
])
def test_an_unknown_fact_and_a_tag_or_reading_as_a_fact_are_refused(build, tmp_path, name, value):
    data = source()
    program = data["programs"][2]
    program["facts"][name] = fact(value)
    assert_names(refused(build, tmp_path, data), program, name)


@pytest.mark.parametrize("name, value", [
    ("colour", "blue"), ("tuition_eur", {"eu_eea": 1}), ("teaching_language", "English"), ("city", "Othertown"),
    ("living_costs_eur", 12000), ("city_population", 250000),
    *[(name, value) for name, values in RIGHT_READINGS.items() for value in (values[0], fact(values[0]))],  # these need a source
    *[(name, value) for name, values in WRONG_TAGS.items() for value in values],
    ("subjects", fact(["mathematics"])),
    ("quiz_field", "astrology"), ("quiz_field", ["engineering"]), ("quiz_field", None),
    ("specializations", "software"), ("specializations", ["astrology"]),
    ("quiz_field", fact("engineering")),
])
def test_a_wrong_or_unknown_tag_and_a_fact_or_reading_as_a_tag_are_refused(build, tmp_path, name, value):
    data = source()
    program = data["programs"][2]
    program["tags"][name] = value
    assert_names(refused(build, tmp_path, data), program, name)


@pytest.mark.parametrize("kind", ["universities", "programs"])
@pytest.mark.parametrize("id", [999, 1, 0, -1000, "1005", 1005.5, True, None])
def test_an_id_under_1000_or_that_is_no_number_is_refused(build, tmp_path, kind, id):
    data = source()
    changed = data[kind][-1]
    if kind == "universities":
        for program in data["programs"]:
            if program["university_id"] == changed["id"]:
                program["university_id"] = id
    changed["id"] = id
    message = refused(build, tmp_path, data)
    assert str(id) in message or changed["name"] in message, message


DUPLICATES = {
    "a university's ID": lambda data: data["universities"][1].update(id=1000),
    "a university's name": lambda data: data["universities"][1].update(name="Synthetic Alpha"),
    "a program's ID": lambda data: data["programs"][1].update(id=1000),
    "a program's name at one university": lambda data: data["programs"][1].update(university_id=1000),
}
MISSING = {
    **{f"a university without {key}": lambda data, key=key: data["universities"][0].pop(key)
       for key in ("id", "name", "country", "city", "website")},
    **{f"a program without {key}": lambda data, key=key: data["programs"][0].pop(key)
       for key in ("id", "university_id", "name", "degree_level", "field", "facts", "tags")},
    **{f"a program without the tag {name}": lambda data, name=name: data["programs"][0]["tags"].pop(name) for name in sorted(REQUIRED_TAGS)},
    "no universities": lambda data: data.pop("universities"),
    "no programs": lambda data: data.pop("programs"),
    "a university without a name in it": lambda data: data["universities"][0].update(name=" "),
    "a program without a name in it": lambda data: data["programs"][0].update(name=""),
    "a program of no university": lambda data: data["programs"][0].update(university_id=1999),
}
UNKNOWN_KEYS = {
    "in the file": lambda data: data.update(comment="Synthetic"),
    "in a university": lambda data: data["universities"][0].update(national_rank=1),
    "in a program": lambda data: data["programs"][0].update(tuition_annual_eur=1),
    "in a fact": lambda data: data["programs"][0]["facts"]["tuition_eur"].update(basis="official"),
    "in a tuition": lambda data: data["programs"][0]["facts"]["tuition_eur"]["value"].update(students=1),
    "in a deadline": lambda data: data["programs"][0]["facts"]["application_deadlines"]["value"][1].update(note="x"),
}


@pytest.mark.parametrize("problem", DUPLICATES)
def test_a_duplicate_is_refused(build, tmp_path, problem):
    data = source()
    DUPLICATES[problem](data)
    refused(build, tmp_path, data)


@pytest.mark.parametrize("problem", MISSING)
def test_a_missing_part_is_refused(build, tmp_path, problem):
    data = source()
    MISSING[problem](data)
    refused(build, tmp_path, data)


@pytest.mark.parametrize("problem", UNKNOWN_KEYS)
def test_an_unknown_key_is_refused_at_every_level(build, tmp_path, problem):
    data = source()
    UNKNOWN_KEYS[problem](data)
    refused(build, tmp_path, data)


@pytest.mark.parametrize("text", ["", "{", "[]", "null", '{"universities": {}, "programs": []}'])
def test_a_file_of_another_form_is_refused(build, tmp_path, text):
    refused(build, tmp_path, text)


def test_a_mistake_in_the_last_program_leaves_no_new_file(build, tmp_path):
    data = source()
    data["programs"][-1]["facts"]["application_deadlines"] = fact([deadline(date="2027-02-30")])
    folder = tmp_path / "empty"
    with pytest.raises(ValueError):
        build(data, folder / "catalog.db")
    assert list(folder.iterdir()) == []


# --- The command ---


def run_command(folder, data):
    copy = BackendCopy(folder)
    shutil.copytree(BACKEND / "scripts", copy.root / "scripts")
    write_catalog(copy.catalog, OLD_CATALOG)
    (copy.data / "real_programs.json").write_text(json.dumps(data), encoding="utf-8")
    env = {**os.environ, "DATABASE_URL": f"sqlite:///{copy.database}"}
    process = subprocess.run(
        [sys.executable, "-W", "ignore", "-m", "scripts.build_catalog"], cwd=copy.root, env=env, capture_output=True, text=True,
        timeout=60)
    return process, copy


def test_the_command_builds_the_catalog_from_the_file_beside_it(tmp_path):
    process, copy = run_command(tmp_path, source())
    assert process.returncode == 0, process.stderr
    assert [row["id"] for row in catalog_rows(copy.catalog)["programs"]] == [1000, 1002, 1003]
    assert not copy.database.exists(), "the build opened the working database"


def test_the_command_fails_and_changes_nothing_when_a_source_is_missing(tmp_path):
    data = source()
    del data["programs"][0]["facts"]["tuition_eur"]["source_url"]
    process, copy = run_command(tmp_path, data)
    assert process.returncode != 0
    assert "tuition_eur" in process.stderr + process.stdout
    assert [row["name"] for row in catalog_rows(copy.catalog)["universities"]] == [row["name"] for row in OLD_CATALOG["universities"]]


def test_the_catalog_has_the_apps_tables_only(build):
    """No table for students (0010), and none missing, which would stop the start."""
    import sqlite3
    from contextlib import closing

    from app.db.catalog import CATALOG_TABLES
    with closing(sqlite3.connect(build(source()))) as connection:
        tables = {name for (name,) in connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")}
    assert tables == {table.name for table in CATALOG_TABLES}
    assert tables < set(Base.metadata.tables)

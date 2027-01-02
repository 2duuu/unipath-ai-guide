"""Where version 2's program data comes from, and what counts as unknown.

Contract: docs/decisions/0017-quiz-v2-questions-and-scoring.md, "Program data". The copy into the
working database is also in tests/core/test_catalog_startup.py.
"""
import json
import logging

import pytest
from sqlalchemy.exc import IntegrityError

from app.db.database import SessionLocal
from tests.core.catalog_backend import BACKEND, CATALOG, BackendCopy, catalog_rows, write_catalog
from tests.core.catalog_backend import detail, program as catalog_program, university as catalog_university
from tests.quiz_v2.contract import (
    ACTIVITIES,
    ANALYTICAL,
    BY_FIELD,
    CAREER_GOALS,
    CLASS_SIZES,
    FIELDS,
    LEVELS,
    RANGES,
    SPECIALIZATIONS,
    SUBJECTS,
    TEACHING_FORMATS,
    THEORY_PRACTICE,
)
from tests.quiz_v2.helpers import SUBMIT_FULL, SUBMIT_QUICK, add_university, answer_list, only, part, program

SAMPLE_FILE = BACKEND / "data" / "sample_program_details.json"


# --- The table ---


def test_the_table_has_the_contracts_columns_and_one_value_per_name(database):
    from app.db.database import ProgramDetailDB

    assert ProgramDetailDB.__tablename__ == "program_details"
    columns = set(ProgramDetailDB.__table__.columns.keys())
    assert columns - {"id"} == {
        "program_id", "name", "value", "basis", "source_url", "excerpt", "retrieved_at", "academic_year"}
    with SessionLocal() as db:
        db.add_all(ProgramDetailDB(program_id=1, name=name, value=True, basis="official") for name in ("dorm", "dorm"))
        with pytest.raises(IntegrityError):
            db.commit()


def test_the_table_belongs_to_the_catalog():
    from app.db.catalog import CATALOG_TABLES

    assert [table.name for table in CATALOG_TABLES].count("program_details") == 1


@pytest.mark.parametrize("basis, status", [
    ("official", "scored"), ("editorial", "scored"), ("sample", "unknown"), ("guess", "unknown"), ("", "unknown")])
def test_only_official_and_editorial_values_count(student, basis, status):
    """An invented value that got into the catalog must not look like a real one."""
    from app.db.database import ProgramDetailDB

    add_university(1, program(1))
    with SessionLocal() as db:
        db.add(ProgramDetailDB(program_id=1, name="dorm", value=True, basis=basis))
        db.commit()
    result = only(student.full({}, {"support": ["dorm"]}))
    assert (part(result, "support")["status"], result["sample_data"]) == (status, False)


# --- Values of the wrong form ---

ENGINEERING = {"fields": {"options": ["engineering"]}}
BUDGET = {"budget": "up_to_5000"}
GRADES = {"grades": {"diploma": "ro_bac", "range": "9_9.49"}}
LIVING = {"living_costs_eur": 1000}
TUITION = {"tuition_eur": {"eu_eea": 1000}}

# Name: the part that needs it, answers of both quizzes, other known values, wrong values
WRONG = {
    "subjects": ("subjects", {"subjects": ["art"]}, {}, {}, ["art", ["alchemy"], ["art", "alchemy"], ["art", 3], {"art": True}, 3]),
    "activities": ("activities", {"activities": ["writing"]}, {}, {}, ["writing", ["reading"]]),
    "career_goals": ("career_goal", {"career_goal": "industry"}, {}, {}, ["industry", ["fame"]]),
    "combines": ("combine_fields", {}, {"combine_fields": ["with_business"]}, {}, ["with_business", ["no"]]),
    "theory_practice": ("theory_practice", {"study_preference": "mix"}, {}, {}, ["mix", ["balanced"], 3]),
    "teaching_formats": ("teaching_formats", {}, {"teaching_formats": ["laboratory"]}, {}, ["laboratory", ["remote"]]),
    "class_size": ("class_size", {}, {"class_size": "small"}, {}, ["tiny", 25, ["small"]]),
    "international_placements": ("work_abroad", {}, {"study_abroad_work": "yes_abroad"}, {}, ["true", 1, "high"]),
    "dorm": ("support", {}, {"support": ["dorm"]}, {}, ["true", 1, 0]),
    "scholarship": ("support", {}, {"support": ["scholarship"]}, {}, ["yes"]),
    "state_funded": ("support", {}, {"support": ["state_funded"]}, {}, [[True]]),
    "tuition_eur": ("cost", BUDGET, {}, LIVING, [1000, {"eu_eea": "1000"}, {"eu_eea": -1}, {"eu_eea": True}, [1000]]),
    "living_costs_eur": ("cost", BUDGET, {}, TUITION, ["1000", -1, True, {"eu_eea": 1000}]),
    "city_population": ("city", {}, {"place": {"kind": "small_town"}}, {}, ["small_town", -1, True]),
    "published_level": ("grades", GRADES, {}, {}, ["9_9.49", {"ro_bac": "40_45"}, {"ro_bac": 9.2}]),
    "work_types": ("work_preferences", ENGINEERING, {"work_type": "design_innovation"}, {}, ["design_innovation"]),
    "industries": ("work_preferences", ENGINEERING, {"industries": ["public_services"]}, {}, [["undecided"]]),
}


@pytest.mark.parametrize("name, value", [(name, value) for name, case in WRONG.items() for value in case[4]],
                         ids=lambda value: value if isinstance(value, str) else json.dumps(value))
def test_a_value_of_the_wrong_form_is_unknown_and_logged(student, caplog, name, value):
    component, quick, full, others, _ = WRONG[name]
    add_university(1, program(417, {"quiz_field": "engineering", **others, name: value}))
    with caplog.at_level(logging.INFO, logger="app"):
        result = only(student.full(quick, full))
    assert part(result, component)["status"] == "unknown"
    assert [r for r in caplog.records if "417" in r.getMessage() and name in r.getMessage()], "not logged"


@pytest.mark.parametrize("value", ["A2", 3, ["B2"], "native"], ids=json.dumps)
def test_a_wrong_language_level_is_unknown(student, caplog, value):
    add_university(1, program(417, {"language_level": value}))
    with caplog.at_level(logging.INFO, logger="app"):
        result = only(student.quick({"languages": [{"language": "en", "level": "B1"}]}))
    assert result["notices"] == ["language_level_unknown"]
    assert [r for r in caplog.records if "417" in r.getMessage() and "language_level" in r.getMessage()], "not logged"


def test_correct_values_are_not_logged(student, caplog):
    add_university(1, program(417, {"quiz_field": "engineering", "subjects": ["art"], "dorm": False, **LIVING, **TUITION}))
    with caplog.at_level(logging.INFO, logger="app"):
        student.full({**ENGINEERING, "subjects": ["art"]}, {"support": ["dorm"]})
    assert "417" not in caplog.text


# --- The test catalog ---

# Fields that a program's name allows. Where two are listed, both are defensible.
COMPUTING, ENGINEER, SCIENCE = "computing_it", "engineering", "natural_sciences_math"
BUILDING, BUSINESS, HUMANITIES = "architecture_construction", "business_economics", "humanities_languages"
HEALTH, SOCIAL = "health_medicine", "social_sciences"
EXPECTED_FIELDS = {
    1: {ENGINEER}, 2: {ENGINEER}, 3: {ENGINEER}, 4: {COMPUTING, ENGINEER}, 5: {COMPUTING}, 6: {ENGINEER},
    7: {COMPUTING}, 8: {HEALTH}, 9: {HEALTH}, 10: {COMPUTING}, 11: {BUSINESS}, 12: {HUMANITIES}, 13: {COMPUTING},
    14: {COMPUTING}, 15: {BUSINESS}, 16: {HUMANITIES}, 17: {BUSINESS}, 18: {HUMANITIES}, 19: {SCIENCE, ENGINEER},
    20: {COMPUTING, HUMANITIES}, 21: {BUILDING}, 22: {COMPUTING}, 23: {BUILDING}, 24: {COMPUTING, ENGINEER},
    25: {COMPUTING}, 26: {BUSINESS}, 27: {SOCIAL}, 28: {BUSINESS}, 29: {COMPUTING, BUSINESS}, 30: {BUSINESS},
    31: {BUSINESS}, 32: {SCIENCE}, 33: {SOCIAL}, 34: {HEALTH}, 35: {HEALTH}, 36: {HEALTH}, 37: {COMPUTING},
}


@pytest.fixture(scope="module")
def tracked_details():
    return catalog_rows(CATALOG, ("program_details",))["program_details"]


def test_the_catalog_holds_only_our_two_tags(tracked_details):
    """No sample and no official value: nothing has been collected yet."""
    assert {row["basis"] for row in tracked_details} == {"editorial"}
    assert {row["name"] for row in tracked_details} == {"quiz_field", "specializations"}
    for name in ("quiz_field", "specializations"):
        assert sorted(row["program_id"] for row in tracked_details if row["name"] == name) == sorted(EXPECTED_FIELDS)


def test_an_editorial_tag_does_not_look_like_a_sourced_fact(tracked_details):
    assert tracked_details
    for row in tracked_details:
        assert not any(row[name] for name in ("source_url", "excerpt", "retrieved_at", "academic_year")), row


def test_the_tags_fit_the_programs_names(tracked_details):
    values = {(row["program_id"], row["name"]): row["value"] for row in tracked_details}
    names = {row["id"]: row["name"] for row in catalog_rows(CATALOG, ("programs",))["programs"]}
    assert set(names) == set(EXPECTED_FIELDS)
    wrong = {names[id]: values.get((id, "quiz_field")) for id, allowed in EXPECTED_FIELDS.items()
             if values.get((id, "quiz_field")) not in allowed}
    assert wrong == {}
    for id, name in names.items():
        tags = values[id, "specializations"]
        assert tags and set(tags) <= set(SPECIALIZATIONS[values[id, "quiz_field"]]), name


# --- Sample data ---


def _amount(value):
    return type(value) in (int, float) and value >= 0


def _choice(options):
    return lambda value: value in options


def _several(options):
    return lambda value: isinstance(value, list) and set(value) <= set(options) and len(set(value)) == len(value)


def _flag(value):
    return type(value) is bool


VALID = {
    "quiz_field": _choice(FIELDS),
    "specializations": _several([option for options in SPECIALIZATIONS.values() for option in options]),
    "activities": _several(ACTIVITIES),
    "career_goals": _several(CAREER_GOALS),
    "combines": _several(["with_business", "with_technology", "with_sciences", "with_humanities_social"]),
    "industries": _several(BY_FIELD["industries"][1]),
    "work_types": _several(BY_FIELD["work_type"][1]),
    "environments": _several(BY_FIELD["environment"][1]),
    "markets": _several(BY_FIELD["market"][1]),
    "work_settings": _several(BY_FIELD["work_setting"][1]),
    "analytical_creative": _choice(ANALYTICAL),
    "patient_contact": _choice(BY_FIELD["patient_contact"][1]),
    "subjects": _several(SUBJECTS),
    "theory_practice": _choice(THEORY_PRACTICE),
    "teaching_formats": _several(TEACHING_FORMATS),
    "class_size": _choice(CLASS_SIZES),
    **dict.fromkeys(["international_placements", "entrance_exam", "state_funded", "scholarship", "dorm"], _flag),
    "tuition_eur": lambda value: (
        isinstance(value, dict) and value and set(value) <= {"eu_eea", "swiss", "other"} and all(map(_amount, value.values()))),
    "living_costs_eur": _amount,
    "city_population": lambda value: type(value) is int and value > 0,
    "language_level": _choice([level for level in LEVELS if level != "native"]),
    "published_level": lambda value: isinstance(value, dict) and value and all(
        level in RANGES.get(diploma, ()) for diploma, level in value.items()),
}


def test_the_sample_file_is_well_formed():
    assert SAMPLE_FILE.is_file(), "backend/data/sample_program_details.json is missing"
    rows = json.loads(SAMPLE_FILE.read_text(encoding="utf-8"))
    assert rows and all(set(row) == {"program_id", "name", "value"} for row in rows)
    keys = [(row["program_id"], row["name"]) for row in rows]
    assert len(set(keys)) == len(keys)
    assert {id for id, _ in keys} <= set(EXPECTED_FIELDS)
    assert not {name for _, name in keys} & {"quiz_field", "specializations"}  # those are real tags
    assert [row for row in rows if row["name"] not in VALID or not VALID[row["name"]](row["value"])] == []


SAMPLE_CATALOG = {
    "universities": [catalog_university(1, "Synthetic Alpha")],
    "programs": [catalog_program(n, 1, f"Program {n}", degree_level="bachelor", language="English") for n in (1, 2, 3, 4)],
    "courses": [], "admission_criteria": [],
    "program_details": [
        *[detail(number, "quiz_field", "engineering") for number in (1, 2, 3, 4)],
        detail(1, "dorm", False, basis="official"), detail(1, "scholarship", True, basis="official"),
        detail(3, "dorm", True, basis="official"), detail(3, "scholarship", True, basis="official"),
        detail(4, "dorm", "yes", basis="official"), detail(4, "scholarship", True, basis="official"),
    ],
}
# Program 1 has a real value instead of its invented one, program 2 only invented ones, program 3 one
# that no answer uses, and program 4 a real value of the wrong form, which stays unknown.
SAMPLE_ROWS = [
    {"program_id": 1, "name": "dorm", "value": True},
    {"program_id": 2, "name": "dorm", "value": True},
    {"program_id": 2, "name": "scholarship", "value": False},
    {"program_id": 3, "name": "class_size", "value": "small"},
    {"program_id": 4, "name": "dorm", "value": False},
]
SAMPLE_SCRIPT = f"""
quick = client.post({SUBMIT_QUICK!r}, json={{
    "quiz_version": 2, "answers": {answer_list({"fields": {"options": ["engineering"]}})!r}}})
assert quick.status_code == 200, quick.text
name = f"synthetic_{{quick.json()['profile_id']}}"
account = client.post("/api/auth/register", json={{
    "username": name, "email": name + "@example.com", "password": "synthetic-password-1"}})
assert account.status_code in (200, 201), account.text
sign_in = {{"Authorization": "Bearer " + account.json()["access_token"]}}
claimed = client.post("/api/user/claim-package", headers=sign_in, json={{"package_tier": "application_prep"}})
assert claimed.status_code == 200, claimed.text
full = client.post({SUBMIT_FULL!r}, headers={{**sign_in, "X-Quiz-Profile-Token": quick.json()["profile_token"]}},
                   json={{"answers": {answer_list({"support": ["dorm", "scholarship"]})!r}}})
assert full.status_code == 200, full.text
result = {{match["program_id"]: [match["sample_data"], next(c["points"] for c in match["components"] if c["id"] == "support")]
          for match in full.json()["matches"]}}
"""
# Points for the support; program 4 is scored by its scholarship alone.
OFF = {"1": [False, 2], "2": [False, None], "3": [False, 4], "4": [False, 4]}
ON = {"1": [False, 2], "2": [True, 2], "3": [True, 4], "4": [False, 4]}


@pytest.fixture(scope="module")
def sample_backend(tmp_path_factory):
    copy = BackendCopy(tmp_path_factory.mktemp("sample"))
    write_catalog(copy.catalog, SAMPLE_CATALOG)
    (copy.data / SAMPLE_FILE.name).write_text(json.dumps(SAMPLE_ROWS), encoding="utf-8")
    return copy


@pytest.mark.parametrize("setting", [None, "", "  ", "false", " False "])
def test_sample_data_is_off_by_default(sample_backend, setting):
    results = sample_backend.start_ok(SAMPLE_SCRIPT, QUIZ_SAMPLE_DATA=setting)
    assert results == OFF


@pytest.mark.parametrize("setting", ["true", " TRUE "])
def test_sample_data_is_marked_and_a_real_value_wins(sample_backend, setting):
    before = catalog_rows(sample_backend.catalog)
    results = sample_backend.start_ok(SAMPLE_SCRIPT, QUIZ_SAMPLE_DATA=setting)
    assert results == ON
    # Neither database holds invented values afterwards.
    assert catalog_rows(sample_backend.catalog) == before
    assert catalog_rows(sample_backend.database) == before


@pytest.mark.parametrize("environment", ["production", " Production "])
def test_production_does_not_start_with_sample_data(sample_backend, environment):
    """APP_ENV is read as in docs/decisions/0008: letter case and spaces around it do not matter."""
    run = sample_backend.start(QUIZ_SAMPLE_DATA="true", APP_ENV=environment)
    assert not run.started
    assert "QUIZ_SAMPLE_DATA" in run.output


@pytest.mark.parametrize("setting", ["1", "yes", "on", "tru"])
def test_any_other_setting_stops_the_start(sample_backend, setting):
    run = sample_backend.start(QUIZ_SAMPLE_DATA=setting)
    assert not run.started
    assert "QUIZ_SAMPLE_DATA" in run.output


def test_a_missing_sample_file_stops_the_start_only_when_it_is_needed(tmp_path):
    copy = BackendCopy(tmp_path)
    write_catalog(copy.catalog, SAMPLE_CATALOG)
    run = copy.start(QUIZ_SAMPLE_DATA="true")
    assert not run.started
    assert SAMPLE_FILE.name in run.output
    copy.start_ok()


@pytest.mark.parametrize("setting", [None, "false"])
def test_production_starts_without_sample_data(sample_backend, setting):
    results = sample_backend.start_ok(SAMPLE_SCRIPT, QUIZ_SAMPLE_DATA=setting, APP_ENV="production")
    assert results["2"] == [False, None]


# --- Version 2 with the test catalog ---

REAL_SCRIPT = """
questions = client.get("/api/questions/initial").json()
quick = client.post("/api/submit/initial", json={"quiz_version": 2, "answers": [
    {"question_id": "degree", "answer": "bachelor"},
    {"question_id": "fields", "answer": {"options": ["computing_it"]}},
    {"question_id": "study_preference", "answer": "mix"},
]})
assert quick.status_code == 200, quick.text
result = {"quiz_version": questions["quiz_version"], "ids": [q["id"] for q in questions["questions"]], "quick": quick.json()}
"""


def test_version_2_works_with_the_test_catalog(tmp_path):
    copy = BackendCopy(tmp_path)
    copy.catalog.write_bytes(CATALOG.read_bytes())
    result = copy.start_ok(REAL_SCRIPT, QUIZ_VERSION="2")
    assert (result["quiz_version"], result["ids"][0]) == (2, "degree")
    quick = result["quick"]
    assert quick["without_programs"] == 80
    # Computer Science at two universities, stored as "balanced", fits a student who wants a mix.
    names = {match["best_program"]["program_name"]: match for match in quick["matches"]}
    assert names["Computer Science"]["match_score"] == pytest.approx(100 * (16 + 5) / 25)
    assert not any(match["sample_data"] for match in [*quick["matches"], *quick["unranked"]])

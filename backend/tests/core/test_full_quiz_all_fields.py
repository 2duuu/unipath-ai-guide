"""Every chosen field of interest counts in the full quiz, not only the first.

Contract: docs/decisions/0011-full-quiz-scoring.md, "Chosen fields". Results for one field,
a skipped field and "other" alone are covered in test_full_quiz_without_field.py.
"""
from itertools import permutations

import pytest
from fastapi.testclient import TestClient

from app.db.database import CourseDB, ProgramDB, SessionLocal, UniversityDB
from app.main import app
from tests.core.synthetic_backend import temporary_database
from tests.core.test_full_quiz_without_field import _full_quiz, _matches, _quick_quiz

STEM, BUSINESS, ENGINEERING = "Synthetic stem program", "Synthetic business program", "Synthetic data engineering"
PROGRAMS = {"business": BUSINESS, "stem": STEM, "engineering": ENGINEERING, "arts_humanities": "Synthetic arts program"}


def _program(field, name, **values):
    """Programs differ only in what a test sets, so equal field scores give equal totals."""
    return ProgramDB(**{
        "name": name, "field": field, "degree_level": "bachelor", "duration_years": 3, "language": "English",
        "tuition_annual_eur": 1000, "strength_rating": 8, "courses": [CourseDB(name=f"Course of {name}")], **values,
    })


@pytest.fixture
def client(tmp_path):
    with temporary_database(tmp_path / "all_fields.db"):
        with SessionLocal() as db:
            db.add(UniversityDB(
                id=1, name="Synthetic University", city="Testville", country="Romania", size="medium",
                tuition_annual_eur=1000, tuition_eu=1000, avg_gpa=3.4, languages_offered=["English"],
                programs=[_program(field, name) for field, name in PROGRAMS.items()],
            ))
            db.commit()
        yield TestClient(app, raise_server_exceptions=False)


def _course_id(program_name):
    with SessionLocal() as db:
        return db.query(CourseDB).filter(CourseDB.name == f"Course of {program_name}").one().id


def _questions(client, fields):
    response = client.get("/api/questions/extended", headers=_quick_quiz(client, {"fields_of_interest": fields}))
    assert response.status_code == 200, response.text
    return response.json()["questions"]


@pytest.mark.parametrize("order", permutations(["stem", "business", "engineering"]), ids="-".join)
def test_all_chosen_fields_match_equally_in_any_order(client, order):
    """The scores are equal, so this also fails if ties follow the order of the choices."""
    matches = _matches(client, {"fields_of_interest": list(order)})
    assert set(matches) == {STEM, BUSINESS, ENGINEERING}
    assert len({match["match_score"] for match in matches.values()}) == 1

    reference = _matches(client, {"fields_of_interest": ["stem", "business", "engineering"]})
    assert list(matches.items()) == list(reference.items())


@pytest.mark.parametrize("fields", [["stem", "business"], ["business", "stem"]], ids="-".join)
def test_a_program_scores_the_same_as_when_its_field_is_the_only_one(client, fields):
    matches = _matches(client, {"fields_of_interest": fields})
    assert set(matches) == {STEM, BUSINESS}
    assert matches[STEM] == _matches(client, {"fields_of_interest": ["stem"]})[STEM]
    assert matches[BUSINESS] == _matches(client, {"fields_of_interest": ["business"]})[BUSINESS]


@pytest.mark.parametrize("fields", [
    ["law", "stem"], ["stem", "law"], ["other", "stem"], ["stem", "other"], ["law", "other", "stem"], ["stem", "stem"],
], ids="-".join)
def test_a_field_without_programs_or_chosen_twice_changes_nothing(client, fields):
    alone = _matches(client, {"fields_of_interest": ["stem"]})
    assert set(alone) == {STEM}
    assert _matches(client, {"fields_of_interest": fields}) == alone


def test_each_reason_names_the_field_of_its_program(client):
    matches = _matches(client, {"fields_of_interest": ["stem", "business"]})
    assert {name: match["reasoning_translations"] for name, match in matches.items()} == {
        STEM: {
            "en": "This is a target program. strong fit for stem",
            "ro": "Acesta este un program țintă. Potrivire bună pentru domeniul STEM",
        },
        BUSINESS: {
            "en": "This is a target program. strong fit for business",
            "ro": "Acesta este un program țintă. Potrivire bună pentru domeniul afaceri",
        },
    }


# --- Specialization questions ---


@pytest.mark.parametrize("fields, first, second", [
    (["stem", "business"], "stem_focus", "bus_specialization"),
    (["business", "stem"], "bus_specialization", "stem_focus"),
], ids=["stem-first", "business-first"])
def test_specialization_questions_follow_the_first_field(client, fields, first, second):
    ids = [question["id"] for question in _questions(client, fields)]
    assert first in ids and second not in ids


def test_a_specialization_raises_fitting_programs_in_any_chosen_field(client):
    headers = _quick_quiz(client, {"fields_of_interest": ["stem", "engineering"]})
    before = _full_quiz(client, headers)
    after = _full_quiz(client, headers, [{"question_id": "stem_focus", "answer": "data_science"}])

    assert set(before) == set(after) == {STEM, ENGINEERING}
    assert after[ENGINEERING]["match_score"] > before[ENGINEERING]["match_score"]
    assert f"perfect match for {ENGINEERING}" in after[ENGINEERING]["reasoning"]
    assert after[STEM] == before[STEM]


# --- Course questions ---


@pytest.mark.parametrize("fields, programs", [
    (["stem", "business"], {STEM, BUSINESS}),
    (["business", "stem"], {STEM, BUSINESS}),
    (["law", "business"], {BUSINESS}),
], ids=["stem-business", "business-stem", "law-business"])
def test_course_questions_come_from_every_chosen_field(client, fields, programs):
    asked = {q["id"] for q in _questions(client, fields) if q["id"].startswith("course_interest_")}
    assert asked == {f"course_interest_{_course_id(name)}" for name in programs}


def test_a_course_answer_counts_for_a_program_of_the_second_field(client):
    headers = _quick_quiz(client, {"fields_of_interest": ["stem", "business"]})
    before = _full_quiz(client, headers)
    after = _full_quiz(client, headers, [{"question_id": f"course_interest_{_course_id(BUSINESS)}", "answer": "high"}])

    assert list(after) == [BUSINESS, STEM]
    assert after[BUSINESS]["match_score"] > before[BUSINESS]["match_score"]
    assert after[STEM] == before[STEM]


# --- Other filters ---


@pytest.mark.parametrize("program, excluding, including", [
    ({"degree_level": "master"}, {"program_duration": "bachelor"}, {"program_duration": "master"}),
    ({"language": "Romanian"}, {"language_preference": "english_only"}, {"language_preference": "either"}),
    ({"tuition_annual_eur": 9000}, {"budget_level": "low"}, {"budget_level": "high"}),
], ids=["degree", "language", "budget"])
def test_other_answers_still_limit_every_chosen_field(client, program, excluding, including):
    limited = {"Limited stem program", "Limited business program"}
    with SessionLocal() as db:
        db.add_all([
            _program(field, f"Limited {field} program", university_id=1, **program) for field in ("stem", "business")
        ])
        db.commit()

    fields = {"fields_of_interest": ["stem", "business"]}
    assert set(_matches(client, {**fields, **excluding})) == {STEM, BUSINESS}
    assert limited <= set(_matches(client, {**fields, **including}))

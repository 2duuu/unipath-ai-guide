"""The full quiz works whichever optional quick quiz answers were given or skipped.

A skipped field of interest means "no preference": programs of every field can match, no
reason mentions a field, and the answers that were given still count. The site sends a
field that was selected and then deselected as an empty list.
"""
import inspect
from itertools import product

import pytest
from fastapi.testclient import TestClient

from app.db.database import CourseDB, ProgramDB, SessionLocal, UniversityDB
from app.main import app
from app.matching.refined_engine import RefinedMatchingEngine
from tests.core.quiz_profile_tokens import HEADER
from tests.core.synthetic_backend import temporary_database

OPTIONAL_ANSWERS = {
    "fields_of_interest": ["stem"],
    "career_focus": "industry",
    "learning_style": "practical",
    "location_preference": "romania",
}
WITHOUT_FIELD = {key: value for key, value in OPTIONAL_ANSWERS.items() if key != "fields_of_interest"}
COMBINATIONS = [
    {key: value for (key, value), given in zip(OPTIONAL_ANSWERS.items(), choice) if given}
    for choice in product((True, False), repeat=len(OPTIONAL_ANSWERS))
]


def _name(answers):
    return "+".join(answers) or "nothing"


def _program(field, degree_level="bachelor", **values):
    return ProgramDB(
        name=f"Synthetic {field} {degree_level}", field=field, degree_level=degree_level, duration_years=3,
        language="English", tuition_annual_eur=1000, **values,
    )


@pytest.fixture
def client(tmp_path):
    with temporary_database(tmp_path / "full_quiz.db"):
        with SessionLocal() as db:
            db.add(UniversityDB(
                name="Synthetic University", city="Testville", country="Romania", size="medium",
                tuition_annual_eur=1000, tuition_eu=1000, avg_gpa=3.4, languages_offered=["English"],
                programs=[
                    # The high rating alone is enough for a "strong fit" reason.
                    _program("stem", strength_rating=9, courses=[CourseDB(name="Synthetic course")]),
                    _program("business", strength_rating=6),
                    _program("engineering", degree_level="master", strength_rating=9),
                ],
            ))
            db.commit()
        yield TestClient(app, raise_server_exceptions=False)


def _as_answers(answers):
    return [{"question_id": key, "answer": value} for key, value in answers.items()]


def _quick_quiz(client, answers):
    """Answer the quick quiz and return the header for the full quiz."""
    body = {"answers": _as_answers({"program_duration": "bachelor", **answers})}
    response = client.post("/api/submit/initial", json=body)
    assert response.status_code == 200, response.text
    return {HEADER: response.json()["profile_token"]}


def _full_quiz(client, headers, answers=()):
    response = client.post("/api/submit/extended", json={"answers": list(answers)}, headers=headers)
    assert response.status_code == 200, response.text
    return {match["program_name"]: match for match in response.json()["matches"]}


def _matches(client, answers):
    return _full_quiz(client, _quick_quiz(client, answers))


@pytest.mark.parametrize("full_quiz", ["unanswered", "answered"])
@pytest.mark.parametrize("answers", COMBINATIONS, ids=_name)
def test_every_combination_of_optional_answers_gets_program_matches(client, answers, full_quiz):
    headers = _quick_quiz(client, answers)
    questions = client.get("/api/questions/extended", headers=headers)
    assert questions.status_code == 200, questions.text
    replies = [
        {"question_id": question["id"], "answer": question["options"][0] if question.get("options") else "robotics"}
        for question in questions.json()["questions"]
    ]

    matches = _full_quiz(client, headers, replies if full_quiz == "answered" else [])

    # The degree level was answered, so the master's program never matches.
    expected = {"Synthetic stem bachelor"}
    if "fields_of_interest" not in answers:
        expected.add("Synthetic business bachelor")
    assert set(matches) == expected


def test_a_deselected_field_is_the_same_as_a_skipped_one(client):
    skipped = _matches(client, WITHOUT_FIELD)
    assert skipped
    assert _matches(client, {**WITHOUT_FIELD, "fields_of_interest": []}) == skipped


@pytest.mark.parametrize("answers", [WITHOUT_FIELD, OPTIONAL_ANSWERS], ids=["field-skipped", "field-given"])
def test_given_answers_reach_the_matching(client, monkeypatch, answers):
    """Checks where the matching starts, whatever effect an answer has on the scores."""
    received = []
    original = RefinedMatchingEngine.find_program_matches

    def observed(*args, **kwargs):
        received.append(inspect.signature(original).bind(*args, **kwargs).arguments)
        return original(*args, **kwargs)

    headers = _quick_quiz(client, answers)
    monkeypatch.setattr(RefinedMatchingEngine, "find_program_matches", observed)
    _full_quiz(client, headers)

    [call] = received
    assert call["extended_profile"].career_focus == "industry"
    assert call["extended_profile"].learning_style == "practical"
    assert call["profile"].location_preference == "romania"
    assert call["profile"].fields_of_interest == answers.get("fields_of_interest", [])


def test_career_focus_counts_as_much_as_with_a_field(client):
    def effect(**field):
        without = _matches(client, field)["Synthetic stem bachelor"]["match_score"]
        return _matches(client, {**field, "career_focus": "industry"})["Synthetic stem bachelor"]["match_score"] - without

    with_field = effect(fields_of_interest=["stem"])
    assert with_field > 0
    assert effect() == pytest.approx(with_field)


@pytest.mark.parametrize("answers, english, romanian", [
    ({}, "", ""),
    # Only the location is a reason: the synthetic programs have no theory and practice balance.
    (WITHOUT_FIELD, " matches romania preference", " Corespunde preferinței tale de locație (România)"),
], ids=["nothing", "career_focus+learning_style+location_preference"])
def test_a_skipped_field_adds_no_match_reason(client, answers, english, romanian):
    matches = _matches(client, answers)
    assert matches
    for match in matches.values():
        assert match["reasoning"] == f"This is a target program.{english}"
        assert match["reasoning_translations"] == {
            "en": f"This is a target program.{english}", "ro": f"Acesta este un program țintă.{romanian}",
        }


# Computed by hand from the weights in docs/decisions/0011. With several fields, each program
# has the score of its own field.
@pytest.mark.parametrize("fields, answers, expected", [
    (["stem"], {}, [("Synthetic stem bachelor", 46.0, "strong fit for stem")]),
    (["stem"], WITHOUT_FIELD, [
        ("Synthetic stem bachelor", 49.8, "strong fit for stem, matches romania preference"),
    ]),
    (["business"], {}, [("Synthetic business bachelor", 43.5, "strong fit for business")]),
    (["business", "stem"], WITHOUT_FIELD, [
        ("Synthetic stem bachelor", 49.8, "strong fit for stem, matches romania preference"),
        ("Synthetic business bachelor", 47.3, "strong fit for business, matches romania preference"),
    ]),
    # Chosen, unlike a skipped field; the catalog has no such program.
    (["other"], WITHOUT_FIELD, []),
], ids=["stem", "stem+others", "business", "two-fields", "other"])
def test_results_with_chosen_fields(client, fields, answers, expected):
    matches = _matches(client, {"fields_of_interest": fields, **answers})
    found = [(name, round(match["match_score"], 2), match["reasoning"]) for name, match in matches.items()]
    assert found == [(name, score, f"This is a target program. {reason}") for name, score, reason in expected]

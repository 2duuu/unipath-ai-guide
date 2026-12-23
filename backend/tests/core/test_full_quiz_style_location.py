"""Learning style, location and the weights of the full quiz.

Contract: docs/decisions/0011-full-quiz-scoring.md. The expected points are written out from
its tables. Each test changes one thing and compares the scores the API returns.
"""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import null

from app.db.database import CourseDB, ProgramDB, SessionLocal, UniversityDB
from app.main import app
from tests.core.synthetic_backend import temporary_database
from tests.core.test_full_quiz_without_field import _as_answers, _full_quiz, _matches, _quick_quiz

STYLE_POINTS, LOCATION_POINTS = 6, 4
INTRO = {"en": "This is a target program.", "ro": "Acesta este un program țintă."}
NAME = "Synthetic program"

THEORY = ("matches your preference for theory", "Se potrivește cu preferința ta pentru teorie")
PRACTICE = (
    "matches your preference for practical study", "Se potrivește cu preferința ta pentru studiul practic",
)
MIX = (
    "matches your preference for a mix of theory and practice",
    "Se potrivește cu preferința ta pentru un echilibru între teorie și practică",
)
STYLE_MISMATCH = (
    "may not match how you like to study",
    "S-ar putea să nu se potrivească cu felul în care preferi să studiezi",
)
LOCATION_MISMATCH = (
    "may not match your geographic preferences", "S-ar putea să nu corespundă preferințelor tale geografice",
)
INTERNATIONAL_GOALS = "aligns with your international work goals"


def _location_match(english, romanian):
    return f"matches {english} preference", f"Corespunde preferinței tale de locație ({romanian})"


@pytest.fixture
def site(tmp_path):
    with temporary_database(tmp_path / "style_location.db"):
        yield TestClient(app, raise_server_exceptions=False)


def _add(name=NAME, university=None, **values):
    """A program with its own university. A test passes only the values it is about."""
    with SessionLocal() as db:
        db.add(UniversityDB(
            **{"name": f"University of {name}", "city": "Testville", "country": "Romania", "size": "medium",
               "tuition_annual_eur": 1000, "tuition_eu": 1000, "avg_gpa": 3.4, "languages_offered": ["English"],
               **(university or {})},
            programs=[ProgramDB(**{
                "name": name, "field": "stem", "degree_level": "bachelor", "duration_years": 3,
                "language": "English", "tuition_annual_eur": 1000, **values,
            })],
        ))
        db.commit()


def _reasoning(reason=None):
    """The whole explanation of a program with at most one reason."""
    return {
        language: f"{INTRO[language]} {text}" if text else INTRO[language]
        for language, text in zip(("en", "ro"), reason or (None, None))
    }


def _points(value):
    return pytest.approx(value, abs=1e-6)


# --- Learning style ---

BALANCES = ["pure_theory", "mostly_theory", "balanced", "applied_science", "industry_applications"]
STYLES = {
    "theoretical": ([1, 1, 0.5, 0, 0], THEORY),
    "practical": ([0, 0, 0.5, 1, 1], PRACTICE),
    "balanced": ([0.5, 0.5, 1, 0.5, 0.5], MIX),
    "lab_experimental": ([0, 0, 0.5, 0.75, 0.75], None),
}


@pytest.mark.parametrize("balance", BALANCES)
@pytest.mark.parametrize("style", STYLES)
def test_learning_style_is_compared_with_the_stored_balance(site, style, balance):
    fits, full_match = STYLES[style]
    fit = fits[BALANCES.index(balance)]
    _add(theory_practice_balance=balance)

    skipped = _matches(site, {})[NAME]
    answered = _matches(site, {"learning_style": style})[NAME]

    assert answered["match_score"] - skipped["match_score"] == _points((fit - 0.5) * STYLE_POINTS)
    assert skipped["reasoning_translations"] == _reasoning()
    assert answered["reasoning_translations"] == _reasoning({1: full_match, 0: STYLE_MISMATCH}.get(fit))


@pytest.mark.parametrize("style", STYLES)
def test_a_missing_balance_is_neutral_and_not_guessed_from_the_text(site, style):
    _add("Applied practical industry program", description="Practical, professional and applied.")
    _add("Theoretical research program", description="Pure, fundamental and academic theory.")

    assert _matches(site, {"learning_style": style}) == _matches(site, {})


# --- Location ---

COUNTRIES = ["Romania", "Germany", "Canada"]
LOCATIONS = {
    "romania": ([1, 0, 0], _location_match("romania", "România")),
    "europe_abroad": ([0, 1, 0], _location_match("europe abroad", "în Europa, în străinătate")),
    "outside_europe": ([0, 0, 1], _location_match("outside europe", "în afara Europei")),
    "no_preference": ([1, 1, 1], None),
}


@pytest.mark.parametrize("country", COUNTRIES)
@pytest.mark.parametrize("location", LOCATIONS)
def test_location_is_compared_with_the_country(site, location, country):
    fits, full_match = LOCATIONS[location]
    fit = fits[COUNTRIES.index(country)]
    _add(university={"country": country})

    skipped = _matches(site, {})[NAME]
    answered = _matches(site, {"location_preference": location})[NAME]

    assert answered["match_score"] - skipped["match_score"] == _points((fit - 0.5) * LOCATION_POINTS)
    assert skipped["reasoning_translations"] == _reasoning()
    assert answered["reasoning_translations"] == _reasoning(full_match if fit else LOCATION_MISMATCH)


# null(): the model replaces a plain None with its default, Romania.
@pytest.mark.parametrize("country", [null(), ""], ids=["null", "blank"])
@pytest.mark.parametrize("location", ["romania", "europe_abroad", "outside_europe"])
def test_an_unknown_country_is_neutral(site, location, country):
    _add(university={"country": country})
    assert _matches(site, {"location_preference": location}) == _matches(site, {})


@pytest.mark.parametrize("country", [*COUNTRIES, "Hungary", "United Kingdom", "Bulgaria", "Ukraine", "ROMANIA"])
def test_location_follows_the_quick_quiz_rule(site, country):
    """Compares the two quizzes, so the rule can change only in both."""
    _add(university={"country": country})

    def scores(answers):
        response = site.post("/api/submit/initial", json={"answers": _as_answers(answers)})
        assert response.status_code == 200, response.text
        [university] = response.json()["matches"]
        return university["match_score"], _matches(site, answers)[NAME]["match_score"]

    quick_skipped, full_skipped = scores({})
    for location in LOCATIONS:
        quick, full = scores({"location_preference": location})
        quick_fit = (quick - quick_skipped) / 10  # a skipped location adds nothing in the quick quiz
        assert full - full_skipped == _points((quick_fit - 0.5) * LOCATION_POINTS), location


# --- The geographic reason ---

ABROAD = [{"question_id": "international_plans", "answer": "yes_abroad"}]


@pytest.mark.parametrize("location, opportunities, mismatches", [
    ("outside_europe", "low", 1),  # both parts mismatch
    ("outside_europe", "high", 1),
    ("romania", "low", 1),
    ("romania", "high", 0),
])
def test_geographic_mismatch_appears_at_most_once(site, location, opportunities, mismatches):
    _add(international_opportunities=opportunities)
    headers = _quick_quiz(site, {"location_preference": location})
    reasons = _full_quiz(site, headers, ABROAD)[NAME]["reasoning_translations"]

    for text, mismatch in zip((reasons["en"], reasons["ro"]), LOCATION_MISMATCH):
        assert text.lower().count(mismatch.lower()) == mismatches
    assert (INTERNATIONAL_GOALS in reasons["en"]) == (opportunities == "high")
    assert ("matches romania preference" in reasons["en"]) == (location == "romania")


# --- Weights ---


def test_a_program_without_any_information_gets_the_neutral_score(site):
    """Nothing answered: no points for grades and budget, 0.6 of the international focus and
    half of every other part."""
    _add()
    neutral = 25 * 0.5 + 16 * 0.5 + 15 * 0.5 + 5 * 0.5 + 5 * 0.6 + STYLE_POINTS * 0.5 + LOCATION_POINTS * 0.5
    assert _matches(site, {})[NAME]["match_score"] == _points(neutral)


STEM = {"fields_of_interest": ["stem"]}
WEIGHTS = {
    # Reduced: 28 to 25, 23 to 18 and 18 to 16.
    "chosen field": ({}, {}, STEM, {}, 25 * 0.2),
    "specialization": ({"name": "Data program"}, STEM, {}, {"stem_focus": "data_science"}, 25 * 0.3),
    "best grades": ({"avg_gpa": 3.4}, {}, {"academic_level": "excellent"}, {}, 18 * 1.0),
    "low grades": ({"avg_gpa": 3.4}, {}, {"academic_level": "below_average"}, {}, 18 * 0.2),
    "grades without program data": ({}, {}, {"academic_level": "good"}, {}, 18 * 0.5),
    "high course interest": ({}, {}, {}, {"course": "high"}, 16 * 0.5),
    "no course interest": ({}, {}, {}, {"course": "none"}, 16 * -0.5),
    # Unchanged.
    "career focus": ({}, {}, {"career_focus": "industry"}, {}, 6 * 0.3),
    "class size": ({}, {}, {}, {"class_size": "large"}, 3 * 0.5),
    "teaching": ({"teaching_format": ["project_based"]}, {}, {}, {"teaching_format": ["project_based"]}, 3 * 0.5),
    "theory and practice": (
        {"theory_practice_balance": "balanced"}, STEM, {}, {"stem_theory_practice": "balanced"}, 3 * 0.5),
    "budget": ({}, {}, {"budget_level": "low"}, {}, 6),
    "interdisciplinary": (
        {"name": "Business program"}, STEM, {}, {"stem_interdisciplinary": ["stem_business"]}, 5 * 0.5),
    "international focus": (
        {"international_opportunities": "high"}, {}, {}, {"international_plans": "yes_abroad"}, 5 * 0.4),
}


@pytest.mark.parametrize("part", WEIGHTS)
def test_each_part_has_its_weight(site, part):
    program, given, quick, full, points = WEIGHTS[part]
    _add(**program, courses=[CourseDB(id=1, name="Synthetic course")])
    full = {"course_interest_1" if key == "course" else key: value for key, value in full.items()}

    [before] = _matches(site, given).values()
    [after] = _full_quiz(site, _quick_quiz(site, {**given, **quick}), _as_answers(full)).values()

    assert after["match_score"] - before["match_score"] == _points(points)


FIT = (
    {"theory_practice_balance": "applied_science"},
    {"learning_style": "practical", "location_preference": "romania", "academic_level": "excellent",
     "career_focus": "industry", "budget_level": "low"},
    {"stem_focus": "data_science", "course_interest_1": "high", "class_size": "large",
     "teaching_format": ["project_based"], "stem_theory_practice": "applied_science",
     "stem_interdisciplinary": ["stem_business"], "international_plans": "yes_abroad"},
    # Everything in full, except the career goal: 0.8 is the most it can reach.
    100 - 6 * 0.2,
)
MISFIT = (
    {"theory_practice_balance": "industry_applications"},
    {"learning_style": "theoretical", "location_preference": "outside_europe",
     "academic_level": "below_average", "career_focus": "public_sector"},
    {"stem_focus": "physics", "course_interest_1": "none", "class_size": "small",
     "teaching_format": ["self_paced"], "stem_theory_practice": "pure_theory",
     "stem_interdisciplinary": ["multiple_stem"], "international_plans": "no_romania"},
    25 * 0.7 + 18 * 0.2 + 6 * 0.5 + 3 * 0.3 + 3 * 0.2 + 3 * 0.3 + 5 * 0.2 + 5 * 0.3,
)


@pytest.mark.parametrize("program, quick, full, points", [FIT, MISFIT], ids=["best", "worst"])
def test_scores_stay_between_0_and_100(site, program, quick, full, points):
    _add("Data and business program", avg_gpa=3.4, teaching_format=["project_based"],
         international_opportunities="high", courses=[CourseDB(id=1, name="Synthetic course")], **program)
    [match] = _full_quiz(site, _quick_quiz(site, {**STEM, **quick}), _as_answers(full)).values()

    assert 0 <= match["match_score"] <= 100
    assert match["match_score"] == _points(points)


# --- Contrasting students ---


@pytest.mark.parametrize("answers, first", [
    ({"learning_style": "theoretical"}, "Theory"),
    ({"learning_style": "practical"}, "Practice"),
    ({"location_preference": "romania"}, "Theory"),
    ({"location_preference": "europe_abroad"}, "Practice"),
    # Learning style weighs more than location.
    ({"learning_style": "theoretical", "location_preference": "europe_abroad"}, "Theory"),
    ({"learning_style": "practical", "location_preference": "romania"}, "Practice"),
], ids=lambda value: "+".join(value.values()) if isinstance(value, dict) else value)
def test_contrasting_students_see_a_different_order(site, answers, first):
    _add("Theory", theory_practice_balance="mostly_theory")
    _add("Practice", theory_practice_balance="applied_science", university={"country": "Germany"})

    assert list(_matches(site, answers))[0] == first


def test_learning_style_does_not_change_the_quick_quiz(site):
    _add(theory_practice_balance="applied_science")
    results = [
        site.post("/api/submit/initial", json={"answers": _as_answers({**STEM, **answers})}).json()["matches"]
        for answers in ({}, {"learning_style": "practical"}, {"learning_style": "theoretical"})
    ]
    assert results[0] and results[0] == results[1] == results[2]

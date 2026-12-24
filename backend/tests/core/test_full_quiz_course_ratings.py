"""Only the courses a student rated count in the full quiz's interest in courses.

Contract: docs/decisions/0011-full-quiz-scoring.md, "Interest in courses". The part is worth
16 points, so a rating changes the total by 16 * (average - 0.5).
"""
import pytest
from fastapi.testclient import TestClient

from app.db.database import CourseDB, ProgramDB, SessionLocal, UniversityDB
from app.main import app
from tests.core.synthetic_backend import temporary_database
from tests.core.test_full_quiz_without_field import _full_quiz, _quick_quiz

POINTS = 16
RATED, OTHER = "Rated program", "Another program"
INTRO = {"en": "This is a target program.", "ro": "Acesta este un program țintă."}


@pytest.fixture
def site(tmp_path):
    with temporary_database(tmp_path / "course_ratings.db"):
        yield TestClient(app, raise_server_exceptions=False)


def _add(name=RATED, courses=5, first_id=1):
    """Programs differ only in name and courses, called "Course <id>"."""
    with SessionLocal() as db:
        db.add(UniversityDB(
            name=f"University of {name}", city="Testville", country="Romania", size="medium",
            tuition_annual_eur=1000, tuition_eu=1000, avg_gpa=3.4, languages_offered=["English"],
            programs=[ProgramDB(
                name=name, field="stem", degree_level="bachelor", duration_years=3, language="English",
                tuition_annual_eur=1000,
                courses=[CourseDB(id=n, name=f"Course {n}") for n in range(first_id, first_id + courses)],
            )],
        ))
        db.commit()


def _rate(site, ratings):
    """The matches of a student who gave these ratings, {course id: level}, and nothing else."""
    answers = [{"question_id": f"course_interest_{n}", "answer": level} for n, level in ratings.items()]
    return _full_quiz(site, _quick_quiz(site, {}), answers)


def _change(site, ratings):
    """The points that the ratings add to the rated program."""
    return _rate(site, ratings)[RATED]["match_score"] - _rate(site, {})[RATED]["match_score"]


def _points(average):
    return pytest.approx(POINTS * (average - 0.5), abs=1e-6)


# --- Score ---


@pytest.mark.parametrize("ratings, average", [
    ({1: "high"}, 1),
    ({1: "medium"}, 0.6),
    ({1: "low"}, 0.3),
    ({1: "none"}, 0),
    ({1: "high", 2: "high"}, 1),
    ({1: "high", 2: "medium"}, 0.8),
    ({1: "high", 2: "low"}, 0.65),
    ({1: "high", 2: "none"}, 0.5),
    ({1: "medium", 2: "none"}, 0.3),
    ({1: "none", 2: "none"}, 0),
], ids=lambda value: "-".join(value.values()) if isinstance(value, dict) else "")
@pytest.mark.parametrize("courses", [2, 5, 12])
def test_the_score_is_the_average_of_the_rated_courses(site, courses, ratings, average):
    """The same ratings add the same points however many courses were not rated."""
    _add(courses=courses)
    assert _change(site, ratings) == _points(average)


def test_answering_high_to_every_course_question_raises_the_score(site):
    """The student can only rate the courses the quiz asks about, fewer than the program has."""
    _add(courses=5)
    headers = _quick_quiz(site, {})
    response = site.get("/api/questions/extended", headers=headers)
    assert response.status_code == 200, response.text
    asked = [q["id"] for q in response.json()["questions"] if q["id"].startswith("course_interest_")]
    assert 0 < len(asked) < 5

    before = _full_quiz(site, headers)
    after = _full_quiz(site, headers, [{"question_id": question, "answer": "high"} for question in asked])
    assert after[RATED]["match_score"] - before[RATED]["match_score"] == _points(1)


@pytest.mark.parametrize("level, order", [("high", [RATED, OTHER]), ("none", [OTHER, RATED])])
def test_ratings_move_a_program_past_an_equal_unrated_one(site, level, order):
    _add()
    _add(OTHER, first_id=101)
    before = _rate(site, {})
    assert before[RATED]["match_score"] == before[OTHER]["match_score"]

    after = _rate(site, {1: level, 2: level})
    assert list(after) == order
    assert after[order[0]]["match_score"] > after[order[1]]["match_score"]


@pytest.mark.parametrize("level", ["high", "none"])
@pytest.mark.parametrize("courses", [0, 5], ids=["no-courses", "unrated-courses"])
def test_ratings_of_another_program_change_nothing(site, courses, level):
    _add(courses=courses)
    _add(OTHER, first_id=101)
    before, after = _rate(site, {}), _rate(site, {101: level})
    assert after[OTHER] != before[OTHER]
    assert after[RATED] == before[RATED]


def test_a_program_without_courses_scores_like_an_unrated_one_without_a_reason(site):
    _add(courses=0)
    _add(OTHER, first_id=101)
    matches = _rate(site, {})
    # Half of the unanswered parts, 0.6 of the international focus, nothing for grades and budget.
    neutral = 25 * 0.5 + POINTS * 0.5 + 15 * 0.5 + 5 * 0.5 + 5 * 0.6 + 6 * 0.5 + 4 * 0.5
    for name in (RATED, OTHER):
        assert matches[name]["match_score"] == pytest.approx(neutral, abs=1e-6)
        assert matches[name]["reasoning_translations"] == INTRO


# --- Reason ---


@pytest.mark.parametrize("ratings, english, romanian", [
    # Exactly one high: that course, wherever it is.
    ({1: "high", 2: "low"}, "you expressed high interest in Course 1", "Ai arătat un interes mare pentru Course 1"),
    ({1: "low", 2: "high"}, "you expressed high interest in Course 2", "Ai arătat un interes mare pentru Course 2"),
    ({1: "none", 2: "high"}, "you expressed high interest in Course 2", "Ai arătat un interes mare pentru Course 2"),
    ({1: "medium", 2: "low", 3: "high"},
     "you expressed high interest in Course 3", "Ai arătat un interes mare pentru Course 3"),
    ({4: "high"}, "you expressed high interest in Course 4", "Ai arătat un interes mare pentru Course 4"),
    # The other reasons.
    ({1: "low", 2: "high", 3: "high"},
     "you expressed high interest in 2 courses", "Ai arătat un interes mare pentru 2 cursuri"),
    ({1: "medium", 2: "low"}, "moderate interest in 1 course(s)", "Interes moderat pentru 1 curs"),
    ({1: "low", 2: "none"}, "some interest shown", "Un oarecare interes"),
    ({1: "none", 2: "none"}, None, None),
], ids=lambda value: "-".join(value.values()) if isinstance(value, dict) else "")
def test_the_reason_fits_the_ratings(site, ratings, english, romanian):
    _add()
    assert _rate(site, ratings)[RATED]["reasoning_translations"] == {
        "en": f"{INTRO['en']} {english}" if english else INTRO["en"],
        "ro": f"{INTRO['ro']} {romanian}" if romanian else INTRO["ro"],
    }

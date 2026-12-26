"""Version 2's questions, in English and Romanian.

Contract: docs/decisions/0017-quiz-v2-questions-and-scoring.md, "Question format" to "Course ratings".
"""
import json

import pytest

from tests.quiz_v2.contract import (
    BY_FIELD,
    COUNTRIES,
    COURSE_OPTIONS,
    FIELDS,
    FULL,
    LEVELS,
    NOT_SURE,
    QUICK,
    RANGES,
    SPECIALIZATIONS,
    full_question_ids,
)
from tests.quiz_v2.helpers import QUICK as QUICK_PATH
from tests.quiz_v2.helpers import add_university, ok, program

ROMANIAN = "ăâîșțĂÂÎȘȚ"
CEDILLA = "şţŞŢ"
# Written the same way in both languages. Everything else must be translated.
SAME_IN_BOTH = {
    "degree": {"master"},
    "countries": {"AT", "BG", "EE", "LI", "MT", "SI"},
    "specialization": {"software", "marketing", "management", "design"},
    "environment": {"startup"},
    "market": {"global", "regional", "local"},
}


def _quick_questions(client, language="en"):
    return ok(client.get(QUICK_PATH, headers={"Accept-Language": language}))


def _definition(question_id, main_field=None):
    if question_id == "specialization":
        return "choice", SPECIALIZATIONS[main_field], None, []
    return {**QUICK, **FULL, **BY_FIELD}[question_id]


def _assert_defined(question, main_field=None):
    """The question's type, options, limit and exclusive options are the contract's."""
    kind, options, maximum, exclusive = _definition(question["id"], main_field)
    assert question["type"] == kind
    assert question["optional"] is True
    given = list(question["options"])
    if kind in ("choice", "multiple_choice"):
        assert given.pop() == NOT_SURE
    if question["id"] == "countries":  # the contract does not order the EU countries
        assert (sorted(given), given[-1]) == (sorted(options), "anywhere")
    else:
        assert given == options
    assert question.get("max_selections") == maximum
    if kind == "multiple_choice":
        assert set(question["exclusive"]) == {NOT_SURE, *exclusive}


def _texts(question):
    """Every text of a question by what it describes. Options without text are an error."""
    options = question.get("options") or []
    assert set(question["labels"]) == set(question["descriptions"]) == set(options), question["id"]
    texts = {("question", None): question["question"]}
    for key in ("labels", "descriptions"):
        texts.update({(key, option): text for option, text in question[key].items()})
    return texts


def _assert_translated(english, romanian):
    assert {key: english[key] for key in english if key not in ("question", "labels", "descriptions", "range_labels")} == {
        key: romanian[key] for key in romanian if key not in ("question", "labels", "descriptions", "range_labels")}
    first, second = _texts(english), _texts(romanian)
    same = SAME_IN_BOTH.get(english["id"], set())
    for (kind, option), text in first.items():
        where = (english["id"], kind, option)
        assert text.strip() and second[kind, option].strip(), where
        assert not set(text) & set(ROMANIAN) and not set(second[kind, option]) & set(CEDILLA), where
        assert "_" not in text + second[kind, option], where  # an ID is not a text
        # Diplomas are proper names.
        if option not in same and english["id"] != "grades":
            assert text != second[kind, option], where


@pytest.fixture
def second_version(monkeypatch):
    monkeypatch.setenv("QUIZ_VERSION", "2")


@pytest.fixture
def catalog(database):
    add_university(1, program(1), city="Iasi")
    add_university(2, program(2), program(3), city="Cluj-Napoca")
    add_university(3, program(4), city="Iasi")
    add_university(4, city="Emptyville")


# --- Which versions exist ---


def test_versions_1_and_2_exist_and_2_is_the_default(client):
    """docs/decisions/0020-quiz-v2-default.md, and 0028-free-explanations.md for explaining both"""
    from app.quiz.versions import QUIZZES, default_quiz_version

    assert list(QUIZZES) == [1, 2]
    assert (QUIZZES[1].explainable, QUIZZES[2].explainable) == (True, True)
    assert default_quiz_version() == 2
    body = _quick_questions(client)
    assert (body["quiz_version"], [question["id"] for question in body["questions"]]) == (2, list(QUICK))


# --- Quick quiz ---


def test_the_quick_quiz_asks_the_contracts_questions_in_order(client, catalog, second_version):
    body = _quick_questions(client)
    assert body["quiz_version"] == 2
    assert [question["id"] for question in body["questions"]] == list(QUICK)


@pytest.mark.parametrize("question_id", QUICK)
def test_a_quick_question_has_the_contracts_options(client, catalog, second_version, question_id):
    [question] = [q for q in _quick_questions(client)["questions"] if q["id"] == question_id]
    _assert_defined(question)


def test_quick_questions_are_in_english_and_romanian(client, catalog, second_version):
    english, romanian = (_quick_questions(client, language)["questions"] for language in ("en", "ro"))
    assert len(english) == len(romanian) == len(QUICK)
    for first, second in zip(english, romanian):
        _assert_translated(first, second)


def test_there_are_32_countries_and_the_grades_have_their_scales(client, catalog, second_version):
    assert len(set(COUNTRIES)) == 27 + 5
    questions = {q["id"]: q for q in _quick_questions(client)["questions"]}
    ranges = questions["grades"]["ranges"]
    assert {diploma: values for diploma, values in ranges.items() if values} == RANGES
    assert questions["languages"]["levels"] == LEVELS


@pytest.mark.parametrize("language", ["en", "ro"])
def test_every_grade_range_has_a_label(client, catalog, second_version, language):
    questions = {q["id"]: q for q in _quick_questions(client, language)["questions"]}
    labels = questions["grades"]["range_labels"]
    for diploma, ranges in RANGES.items():
        assert set(labels[diploma]) == set(ranges)
        for name in ranges:
            assert labels[diploma][name].strip() and "_" not in labels[diploma][name], (diploma, name)


# --- Full quiz ---


@pytest.mark.parametrize("main_field", FIELDS)
def test_the_full_quiz_follows_the_main_field(student, catalog, main_field):
    """The main field decides, not the order in which the fields were chosen."""
    other = "law" if main_field != "law" else "education"
    answers = {"fields": {"options": [other, main_field], "main": main_field}}
    questions = student.full_questions(answers)
    assert [question["id"] for question in questions] == full_question_ids(main_field)
    for question in questions:
        if question["id"] == "interest_text":
            assert (question["type"], question["optional"]) == ("text", True)
        else:
            _assert_defined(question, main_field)


@pytest.mark.parametrize("answers", [{}, {"fields": None}], ids=["missing", "null"])
def test_without_fields_the_full_quiz_asks_for_a_text(student, catalog, answers):
    questions = student.full_questions(answers)
    assert [question["id"] for question in questions] == full_question_ids(None)


def test_a_single_field_is_the_main_field(student, catalog):
    questions = student.full_questions({"fields": {"options": ["health_medicine"]}})
    assert [question["id"] for question in questions] == full_question_ids("health_medicine")


@pytest.mark.parametrize("main_field", FIELDS)
def test_full_questions_are_in_english_and_romanian(student, catalog, main_field):
    answers = {"fields": {"options": [main_field]}}
    english, romanian = (student.full_questions(answers, language) for language in ("en", "ro"))
    assert len(english) == len(romanian) == len(full_question_ids(main_field))
    for first, second in zip(english, romanian):
        _assert_translated(first, second)


def test_cities_are_those_of_the_catalogs_programs(student, catalog):
    """A city whose universities have no programs could never match."""
    [place] = [question for question in student.full_questions({}) if question["id"] == "place"]
    assert sorted(place["cities"]) == ["Cluj-Napoca", "Iasi"]


@pytest.mark.parametrize("stored", [("Bucuresti",), ("Bucharest", "Bucuresti")])
def test_bucharest_is_offered_once(student, stored):
    """The catalog spells it in two ways."""
    for number, city in enumerate((*stored, "Iasi"), start=1):
        add_university(number, program(number), city=city)
    [place] = [question for question in student.full_questions({}) if question["id"] == "place"]
    assert place["cities"] == ["Bucharest", "Iasi"]


# --- Course ratings ---


def _add_course_programs():
    """Program 3 fits best, then 1, 2 and 4: subjects decide."""
    subjects = {1: ["physics", "biology"], 2: ["physics"], 3: ["physics", "biology", "chemistry"], 4: ["history"]}
    for number, listed in subjects.items():
        add_university(
            number,
            program(number, {"quiz_field": "computing_it", "subjects": listed}, name=f"Hidden program {number}",
                    courses=[number * 10, number * 10 + 1, number * 10 + 2]),
            name=f"Hidden university {number}", city=f"Hiddentown {number}")


RATE_ANSWERS = {"fields": {"options": ["computing_it"]}, "subjects": ["physics", "biology", "chemistry"]}


@pytest.mark.parametrize("language", ["en", "ro"])
def test_course_questions_come_last_two_from_each_of_the_three_best_programs(student, database, language):
    _add_course_programs()
    questions = student.full_questions(RATE_ANSWERS, language)
    expected = [30, 31, 10, 11, 20, 21]
    courses = questions[-len(expected):]
    assert [q["id"] for q in questions[:-len(expected)]] == full_question_ids("computing_it")
    assert [q["id"] for q in courses] == [f"course_interest_{number}" for number in expected]
    for number, question in zip(expected, courses):
        assert f"Course {number}" in question["question"]
        assert question["options"] == COURSE_OPTIONS  # without not_sure: a skipped rating is left out
        assert (question["type"], question["optional"]) == ("choice", True)
        _texts(question)
        # Students judge the course, so nothing tells them whose it is.
        assert "Hidden" not in json.dumps(question)


def test_course_questions_are_in_english_and_romanian(student, database):
    _add_course_programs()
    english, romanian = (student.full_questions(RATE_ANSWERS, language)[-6:] for language in ("en", "ro"))
    for first, second in zip(english, romanian):
        assert first["id"].startswith("course_interest_")
        _assert_translated(first, second)


def test_course_questions_only_use_programs_that_pass_the_filters(student, database):
    _add_course_programs()
    questions = student.full_questions({**RATE_ANSWERS, "degree": "master"})
    assert [q["id"] for q in questions] == full_question_ids("computing_it")


@pytest.mark.parametrize("answers, expected", [
    # 1 and 2 know nothing about the subjects, so they are not ranked. 3 and 4 are, whatever their score.
    ({"subjects": ["art"]}, [40, 41, 30, 31, 10, 11]),
    ({}, [10, 11, 20, 21, 30, 31]),
], ids=["ranked-then-unranked", "nothing-ranked"])
def test_unranked_programs_give_course_questions_after_the_ranked_ones(student, database, answers, expected):
    known = {3: {"subjects": ["history"]}, 4: {"subjects": ["art"]}}
    add_university(1, *[
        program(number, known.get(number), courses=[number * 10, number * 10 + 1]) for number in (1, 2, 3, 4)])
    ids = [question["id"] for question in student.full_questions(answers)]
    assert ids == [*full_question_ids(None), *[f"course_interest_{number}" for number in expected]]


@pytest.mark.parametrize("names, expected", [
    # Programs 1, 2 and 3 are the best, in this order. Courses 10 to 13, 20 to 23 and 30 to 33.
    ({10: "Algebra", 20: "Algebra"}, [10, 11, 21, 22, 30, 31]),
    ({11: "Algebra", 20: "Algebra", 21: "Course 10"}, [10, 11, 22, 23, 30, 31]),
    ({10: "Algebra", 30: "Algebra"}, [10, 11, 20, 21, 31, 32]),
    ({12: "Algebra", 20: "Algebra"}, [10, 11, 20, 21, 30, 31]),  # course 12 was not asked
    ({20: "Course 10", 21: "Course 11", 22: "Course 10"}, [10, 11, 23, 30, 31]),  # only one is left
    ({10: "Algebra", 11: "Algebra"}, [10, 12, 20, 21, 30, 31]),  # twice in one program
], ids=["first-course", "both-courses", "third-program", "not-asked-before", "too-few-left", "same-program"])
def test_a_course_name_is_asked_only_once(student, database, names, expected):
    """A course named like one already asked is replaced by the program's next one."""
    from app.db.database import CourseDB, SessionLocal

    for number in (1, 2, 3):
        add_university(number, program(number, courses=range(number * 10, number * 10 + 4)))
    with SessionLocal() as db:
        for id, name in names.items():
            db.get(CourseDB, id).name = name
        db.commit()
    courses = [question for question in student.full_questions({}) if question["id"].startswith("course_interest_")]
    assert [question["id"] for question in courses] == [f"course_interest_{number}" for number in expected]

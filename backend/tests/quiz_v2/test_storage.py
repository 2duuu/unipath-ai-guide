"""What version 2 stores, old databases, and going back to version 1.

Contract: docs/decisions/0017-quiz-v2-questions-and-scoring.md, "Storage", and
docs/decisions/0016-quiz-versions.md. Explanations of version 2 are in tests/llm/.
"""
import sqlite3
from contextlib import closing

import jwt
import pytest

from app.core import security
from app.db.database import QuizResultDB, SessionLocal, StudentProfileDB
from tests.core.catalog_backend import OLD_CATALOG, BackendCopy, write_catalog
from tests.core.test_catalog_startup import WORKERS, create_old_database
from tests.core.test_quiz_version_columns import _columns, _rows
from tests.quiz_v2.contract import QUICK
from tests.quiz_v2.helpers import QUICK as QUICK_PATH
from tests.quiz_v2.helpers import SUBMIT_QUICK, add_university, ok, only, part, program

QUICK_ANSWERS = {
    "fields": {"options": ["engineering"]}, "subjects": ["mathematics", "physics"], "budget": "up_to_5000",
    "grades": {"diploma": "ro_bac", "range": "9_9.49"}, "languages": [{"language": "en", "level": "B2"}],
}
FULL_ANSWERS = {"specialization": "mechanical", "class_size": "small", "citizenship": "swiss"}
DETAILS = {
    "quiz_field": "engineering", "specializations": ["mechanical"], "subjects": ["mathematics"], "class_size": "small",
    "language_level": "B2", "published_level": {"ro_bac": "9_9.49"},
    "tuition_eur": {"eu_eea": 9000, "swiss": 1000}, "living_costs_eur": 1000,
}


@pytest.fixture
def owner(database):
    with SessionLocal() as db:
        db.add(StudentProfileDB(id=500, username="synthetic_owner", email="owner@example.com"))
        db.commit()
    return {"Authorization": f"Bearer {security.create_access_token({'user_id': 500})}"}


def _stored(profile_id):
    with SessionLocal() as db:
        return db.get(StudentProfileDB, profile_id).quiz_answers


# --- Answers ---


def test_the_full_quiz_adds_to_the_quick_quizs_answers(student):
    add_university(1, program(1, DETAILS))
    headers = student.start(QUICK_ANSWERS)
    body = ok(student.submit_full(headers, FULL_ANSWERS))
    result = only(body)
    points = {name: part(result, name)["points"] for name in ("field", "subjects", "class_size", "cost", "grades")}
    assert points == {"field": 20, "subjects": 4, "class_size": 3, "cost": 8, "grades": 8}
    stored = _stored(body["profile_id"])
    assert stored == {**QUICK_ANSWERS, **FULL_ANSWERS}


def test_unanswered_questions_are_not_stored(student):
    skipped = {"degree": "not_sure", "activities": [], "career_goal": None, "countries": ["not_sure"]}
    assert _stored(student.quick({**QUICK_ANSWERS, **skipped})["profile_id"]) == QUICK_ANSWERS


def test_the_full_quiz_cannot_change_a_quick_answer(student):
    add_university(1, program(1, DETAILS))
    headers = student.start(QUICK_ANSWERS)
    refused = student.submit_full(headers, {"class_size": "small", "subjects": ["art"]})
    assert refused.status_code == 422
    body = ok(student.submit_full(headers, {}))
    assert _stored(body["profile_id"]) == QUICK_ANSWERS
    assert part(only(body), "subjects")["points"] == 4


@pytest.mark.parametrize("second, status, points", [
    ({"class_size": "large"}, "scored", 0), ({"class_size": "not_sure"}, "not_asked", None), ({}, "not_asked", None),
], ids=["changed", "cleared", "left-out"])
def test_submitting_the_full_quiz_again_replaces_its_answers(student, second, status, points):
    add_university(1, program(1, DETAILS, courses=[1]))
    headers = student.start(QUICK_ANSWERS)
    first = only(ok(student.submit_full(headers, {**FULL_ANSWERS, "course_interest_1": "high"})))
    assert (part(first, "class_size")["points"], part(first, "courses")["points"]) == (3, 10)
    body = ok(student.submit_full(headers, second))
    size = part(only(body), "class_size")
    assert (size["status"], size["points"]) == (status, points)
    assert part(only(body), "courses")["status"] == "not_asked"
    kept = second if status == "scored" else {}
    assert _stored(body["profile_id"]) == {**QUICK_ANSWERS, **kept}


def test_version_1_does_not_use_the_column(client, database):
    body = ok(client.post(SUBMIT_QUICK, json={"answers": [{"question_id": "fields_of_interest", "answer": ["stem"]}]}))
    assert _stored(body["profile_id"]) is None


def test_responses_are_not_cached_and_give_their_connections_back(client, student, database):
    """The rules that version 1 follows (docs/decisions/0002 and 0007)."""
    add_university(1, program(1, DETAILS, courses=[1, 2]))
    quick = student.submit_quick(QUICK_ANSWERS)
    headers = {"X-Quiz-Profile-Token": ok(quick)["profile_token"], "Accept-Language": "ro"}
    questions = client.get("/api/questions/extended", headers=headers)
    full = student.submit_full(headers, FULL_ANSWERS)
    refused = student.submit_full(headers, {"class_size": "enormous"})
    assert [r.status_code for r in (quick, questions, full, refused)] == [200, 200, 200, 422]
    assert [r.headers.get("Cache-Control") for r in (quick, questions, full)] == ["no-store"] * 3
    assert questions.headers["Content-Language"] == "ro" and "Accept-Language" in questions.headers["Vary"]
    assert database.engine.pool.checkedout() == 0


# --- Saved results ---


def test_a_signed_in_students_quick_result_is_saved_as_version_2(client, student, owner):
    add_university(1, program(1, {"quiz_field": "engineering", "subjects": ["mathematics"]}), name="Synthetic Second")
    add_university(2, program(2, DETAILS), name="Synthetic First")
    answers = {name: QUICK_ANSWERS[name] for name in ("fields", "subjects", "grades")}
    body = student.quick(answers, headers=owner)
    names = [match["university_name"] for match in body["matches"]]
    assert names == ["Synthetic First", "Synthetic Second"]

    [saved] = ok(client.get("/api/quiz/results", headers=owner))["quiz_results"]
    assert (saved["quiz_version"], saved["quiz_type"]) == (2, "initial")
    assert saved["matched_universities"] == names
    assert saved["main_match_field"] == names[0]
    assert saved["description"] is None
    assert saved["compatibility_score"] == pytest.approx(body["matches"][0]["match_score"])
    with SessionLocal() as db:
        assert db.query(QuizResultDB).one().quiz_answers == answers


def test_a_result_without_matches_is_saved_too(client, student, owner):
    body = student.quick({"degree": "bachelor"}, headers=owner)
    assert body["matches"] == []
    [saved] = ok(client.get("/api/quiz/results", headers=owner))["quiz_results"]
    assert (saved["quiz_version"], saved["matched_universities"]) == (2, [])


def test_an_anonymous_result_is_not_saved(student):
    student.quick(QUICK_ANSWERS)
    with SessionLocal() as db:
        assert db.query(QuizResultDB).count() == 0


# --- Going back to version 1 ---


@pytest.mark.parametrize("setting", ["1", "2"])
def test_a_started_quiz_finishes_as_version_2_and_a_new_one_follows_the_setting(client, student, monkeypatch, setting):
    add_university(1, program(1, DETAILS))
    monkeypatch.setenv("QUIZ_VERSION", "2")
    started = ok(client.get(QUICK_PATH))
    assert (started["quiz_version"], [q["id"] for q in started["questions"]]) == (2, list(QUICK))

    monkeypatch.setenv("QUIZ_VERSION", setting)
    body = student.quick(QUICK_ANSWERS)
    assert body["scoring_version"] == "quiz-v2-1"
    claims = jwt.decode(body["profile_token"], security.SECRET_KEY, algorithms=[security.ALGORITHM])
    assert claims["quiz_version"] == 2
    headers = {"X-Quiz-Profile-Token": body["profile_token"]}
    questions = ok(client.get("/api/questions/extended", headers=headers))["questions"]
    assert "work_type" in [question["id"] for question in questions]
    assert ok(student.submit_full(headers, FULL_ANSWERS))["scoring_version"] == "quiz-v2-1"

    assert ok(client.get(QUICK_PATH))["quiz_version"] == int(setting)


# --- Databases from before version 2 ---

TABLE, COLUMN = "student_profiles", "quiz_answers"


@pytest.fixture
def old_backend(tmp_path):
    """A started backend with student data and without the new column."""
    copy = BackendCopy(tmp_path)
    write_catalog(copy.catalog, OLD_CATALOG)
    create_old_database(copy.database)
    copy.start_ok()
    assert COLUMN in _columns(copy.database)[TABLE], "student_profiles has no quiz_answers column"
    with closing(sqlite3.connect(copy.database)) as connection:
        connection.execute(f"ALTER TABLE {TABLE} DROP COLUMN {COLUMN}")
        connection.commit()
    copy.columns = _columns(copy.database)
    copy.before = _rows(copy.database, copy.columns)
    assert len(copy.before[TABLE]) == 1
    return copy


def assert_only_the_column_was_added(backend):
    expected = {table: sorted([*names, COLUMN] if table == TABLE else names) for table, names in backend.columns.items()}
    assert {table: sorted(names) for table, names in _columns(backend.database).items()} == expected
    assert _rows(backend.database, backend.columns) == backend.before


def test_an_old_database_gains_the_column_once(old_backend):
    old_backend.start_ok()
    assert_only_the_column_was_added(old_backend)
    before = old_backend.database.read_bytes()
    old_backend.start_ok()
    assert old_backend.database.read_bytes() == before


def test_workers_starting_together_add_the_column_once(old_backend):
    runs = old_backend.start_together(WORKERS)
    assert all(run.started for run in runs), next(run.output for run in runs if not run.started)
    assert_only_the_column_was_added(old_backend)

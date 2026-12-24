"""Deleting a version 2 quick quiz removes both of its copies.

Contract: "Deleting a saved quiz" in docs/contracts.md, and "Storage" in
docs/decisions/0017-quiz-v2-questions-and-scoring.md. The general rules, such as who may delete,
are in tests/core/test_delete_saved_quiz.py.
"""
import json

import pytest

from app.core import security
from app.db.database import QuizResultDB, SavedQuizAttemptDB, SessionLocal, StudentProfileDB
from tests.quiz_v2.helpers import add_university, ok, program

TABLES = {"attempts": SavedQuizAttemptDB, "results": QuizResultDB}
# The quick quiz has no free text question, so there is no case with one.
ANSWERED = {"subjects": ["mathematics"], "career_goal": "industry"}


@pytest.fixture
def headers(database):
    add_university(1, program(1, {"subjects": ["mathematics"]}))
    with SessionLocal() as db:
        db.add(StudentProfileDB(id=500, username="synthetic_owner", email="owner@example.com"))
        db.commit()
    return {"Authorization": f"Bearer {security.create_access_token({'user_id': 500})}"}


def _take(client, student, headers, answers):
    """Take the quiz and save the attempt with the answers as submitted, as the site does."""
    body = student.quick(answers, headers=headers)
    ok(client.post("/api/quiz/save-attempt", headers=headers, json={
        "quiz_type": "initial", "quiz_version": 2, "num_questions": 11, "main_match": "Synthetic",
        "score_percentage": 80, "matched_universities": ["Synthetic"], "quiz_answers": answers}))
    return body


def _saved():
    with SessionLocal() as db:
        return {side: [id for (id,) in db.query(table.id).order_by(table.id)] for side, table in TABLES.items()}


@pytest.mark.parametrize("side", TABLES)
@pytest.mark.parametrize("skipped", [
    {}, {"degree": "not_sure"}, {"activities": ["not_sure"]}, {"degree": None}, {"activities": []},
    {"fields": {"options": []}}, {"languages": []},
    {"degree": "not_sure", "activities": ["not_sure"], "budget": "not_sure", "countries": ["not_sure"]},
], ids=json.dumps)
def test_both_copies_go_and_the_profile_keeps_only_real_answers(client, student, headers, side, skipped):
    body = _take(client, student, headers, {**ANSWERED, **skipped})
    saved = _saved()
    assert {name: len(ids) for name, ids in saved.items()} == {"attempts": 1, "results": 1}
    with SessionLocal() as db:
        assert db.get(StudentProfileDB, body["profile_id"]).quiz_answers == ANSWERED

    assert ok(client.delete(f"/api/quiz/{side}/{saved[side][0]}", headers=headers)) == {"deleted": True}
    assert _saved() == {"attempts": [], "results": []}


@pytest.mark.parametrize("side", TABLES)
def test_a_null_inside_an_answer_does_not_separate_the_copies(client, student, headers, side):
    body = _take(client, student, headers, {"fields": {"options": ["engineering"], "main": None}})
    with SessionLocal() as db:
        assert db.get(StudentProfileDB, body["profile_id"]).quiz_answers == {"fields": {"options": ["engineering"]}}
    ok(client.delete(f"/api/quiz/{side}/{_saved()[side][0]}", headers=headers))
    assert _saved() == {"attempts": [], "results": []}


@pytest.mark.parametrize("side", TABLES)
def test_another_quiz_with_different_answers_stays(client, student, headers, side):
    """Regression guard."""
    _take(client, student, headers, ANSWERED)
    _take(client, student, headers, {**ANSWERED, "career_goal": "entrepreneurship"})
    before = _saved()
    ok(client.delete(f"/api/quiz/{side}/{before[side][0]}", headers=headers))
    assert _saved() == {name: ids[1:] for name, ids in before.items()}

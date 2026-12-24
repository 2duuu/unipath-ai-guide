"""Deleting a quiz from the account's history.

Contract: "Deleting a saved quiz" in docs/contracts.md (COMPARE-8). A quick quiz taken while
signed in is stored twice, as a result and as an attempt, and both copies go together.
"""
import logging
from datetime import datetime, timedelta

import pytest

from app.core import security
from app.db.database import QuizResultDB, SavedQuizAttemptDB, SessionLocal, StudentProfileDB
from tests.core.quiz_profile_tokens import signed_token
from tests.core.synthetic_backend import ObservedApp, temporary_database
from tests.core.test_full_quiz_style_location import _add

TABLES = {"attempts": SavedQuizAttemptDB, "results": QuizResultDB}
OTHER = {"attempts": "results", "results": "attempts"}
both_sides = pytest.mark.parametrize("side", TABLES)
DELETED = (200, {"deleted": True})
NOT_FOUND = (404, {"detail": "Quiz not found"})
ANSWERS = {"program_duration": "bachelor", "fields_of_interest": ["stem", "business"], "gpa": 3.4}
START = datetime(2026, 1, 15, 10, 0, 0)


class Site:
    def __init__(self, database):
        self.database = database
        self.app = ObservedApp(database)
        self.client = self.app.client()
        self.owner, self.other = self.account("synthetic_owner"), self.account("synthetic_other")

    def account(self, username):
        with SessionLocal() as db:
            account = StudentProfileDB(username=username, email=f"{username}@example.com")
            db.add(account)
            db.commit()
            return account.id

    def headers(self, account_id):
        return {"Authorization": f"Bearer {security.create_access_token({'user_id': account_id})}"}

    def add(self, side, seconds=0, answers=None, quiz_type="initial", owner=None):
        """A saved quiz, `seconds` after START."""
        fields = {"quiz_label": "Synthetic"} if side == "attempts" else {}
        with SessionLocal() as db:
            row = TABLES[side](
                student_profile_id=owner or self.owner, quiz_type=quiz_type,
                quiz_answers=ANSWERS if answers is None else answers,
                created_at=(START + timedelta(seconds=seconds)).isoformat(), **fields)
            db.add(row)
            db.commit()
            return side, row.id

    def saved(self):
        with SessionLocal() as db:
            return {(side, row_id) for side, table in TABLES.items() for (row_id,) in db.query(table.id)}

    def delete(self, side, quiz_id, headers=None):
        headers = self.headers(self.owner) if headers is None else headers
        return self.client.delete(f"/api/quiz/{side}/{quiz_id}", headers=headers)


@pytest.fixture
def site(tmp_path):
    with temporary_database(tmp_path / "saved.db") as database:
        yield Site(database)


def _result(response):
    return response.status_code, response.json()


# --- What is deleted ---


@both_sides
@pytest.mark.parametrize("quiz_type", ["initial", "extended"])
def test_a_quiz_without_a_second_copy(site, side, quiz_type):
    quiz = site.add(side, quiz_type=quiz_type)
    kept = site.add(side, 60, {"program_duration": "master"}, quiz_type)
    assert _result(site.delete(*quiz)) == DELETED
    assert site.saved() == {kept}
    assert _result(site.delete(*quiz)) == NOT_FOUND


@both_sides
def test_both_copies_of_a_real_quick_quiz(site, side):
    """Stored by the app itself, as the site does it."""
    _add("Synthetic program", field="stem")
    headers = site.headers(site.owner)
    answers = {"program_duration": "bachelor", "fields_of_interest": ["stem"], "academic_level": "good"}
    submitted = site.client.post("/api/submit/initial", headers=headers, json={
        "answers": [{"question_id": key, "answer": value} for key, value in answers.items()]})
    assert submitted.status_code == 200, submitted.text
    attempt = site.client.post("/api/quiz/save-attempt", headers=headers, json={
        "quiz_type": "initial", "num_questions": 3, "main_match": "Synthetic", "score_percentage": 80,
        "matched_universities": ["Synthetic"], "quiz_answers": answers})
    assert attempt.status_code == 200, attempt.text
    ids = dict(site.saved())
    assert set(ids) == set(TABLES)

    assert _result(site.delete(side, ids[side])) == DELETED
    assert site.saved() == set()
    assert site.client.get("/api/quiz/results", headers=headers).json() == {"quiz_results": []}
    assert site.client.get("/api/quiz/attempts", headers=headers).json() == {"quiz_attempts": []}


@both_sides
def test_the_order_of_the_answers_does_not_matter(site, side):
    quiz = site.add(side)
    site.add(OTHER[side], 1, dict(reversed(ANSWERS.items())))
    assert _result(site.delete(*quiz)) == DELETED
    assert site.saved() == set()


@both_sides
@pytest.mark.parametrize("seconds, closest", [([-500, 3, 400], 1), ([-2, 30], 0), ([90, -100, -40], 2)])
def test_only_the_closest_of_several_equal_quizzes(site, side, seconds, closest):
    quiz = site.add(side)
    copies = [site.add(OTHER[side], second) for second in seconds]
    same_side = site.add(side, 1)  # the same answers again, seconds later
    assert _result(site.delete(*quiz)) == DELETED
    assert site.saved() == {same_side, *copies} - {copies[closest]}


@both_sides
def test_other_quizzes_stay(site, side):
    other = OTHER[side]
    quiz = site.add(side)
    kept = {
        site.add(other, 1, {**ANSWERS, "gpa": 3.5}),
        site.add(other, 1, {key: ANSWERS[key] for key in ["program_duration", "gpa"]}),
        site.add(other, 1, {**ANSWERS, "fields_of_interest": ["stem"]}),
        site.add(other, 1, quiz_type="extended"),
        site.add(other, 0, owner=site.other),
        site.add(side, 1),
        site.add(side, 0, owner=site.other),
    }
    assert _result(site.delete(*quiz)) == DELETED
    assert site.saved() == kept


@both_sides
def test_a_full_quiz_is_deleted_alone(site, side):
    """Only the quick quiz is stored twice, so equal answers mean nothing here."""
    quiz = site.add(side, quiz_type="extended")
    kept = {site.add(OTHER[side], 0, quiz_type="extended"), site.add(OTHER[side], 0), site.add(side, 0)}
    assert _result(site.delete(*quiz)) == DELETED
    assert site.saved() == kept


def test_nothing_else_in_the_database_changes(site):
    quiz = site.add("attempts", quiz_type="extended")
    before = site.database.rows()
    assert _result(site.delete(*quiz)) == DELETED
    after = site.database.rows()
    assert {table for table in before if before[table] != after[table]} == {"saved_quiz_attempts"}


@pytest.mark.parametrize("quiz_type", ["initial", "extended"])
def test_the_saved_comparison_stays(site, quiz_type):
    snapshot = signed_token({"type": "results_snapshot", "results": {
        "schema_version": "1", "scoring_version": "full-quiz-2", "programs": []}})
    headers = site.headers(site.owner)
    saved = site.client.put("/api/quiz/latest-results", json={"snapshot": snapshot}, headers=headers)
    assert saved.status_code == 200, saved.text
    assert _result(site.delete(*site.add("attempts", quiz_type=quiz_type))) == DELETED
    latest = site.client.get("/api/quiz/latest-results", headers=headers).json()
    assert latest["saved_at"] == saved.json()["saved_at"]


# --- Who may delete ---


@both_sides
def test_another_accounts_quiz_looks_as_if_it_did_not_exist(site, side):
    quiz = site.add(side, owner=site.other)
    copy = site.add(OTHER[side], 1, owner=site.other)
    foreign, missing = site.delete(*quiz), site.delete(side, 999_999)
    assert _result(foreign) == _result(missing) == NOT_FOUND
    assert foreign.headers == missing.headers
    assert site.saved() == {quiz, copy}


@both_sides
def test_an_id_from_the_other_list_is_not_found(site, side):
    quiz = site.add(OTHER[side])
    assert _result(site.delete(side, quiz[1])) == NOT_FOUND
    assert site.saved() == {quiz}


@both_sides
@pytest.mark.parametrize("quiz_id", ["0", "-1", "synthetic", "1.5", str(2**63), "9" * 40])
def test_impossible_ids(site, side, quiz_id):
    quiz = site.add(side)
    response = site.delete(side, quiz_id)
    assert response.status_code in (404, 422), response.text
    assert site.saved() == {quiz}


@both_sides
@pytest.mark.parametrize("kind", ["missing", "quiz profile", "refresh", "expired", "malformed", "deleted account"])
def test_only_the_signed_in_account(site, side, kind):
    quiz = site.add(side)
    claims = {"user_id": site.owner, "profile_id": site.owner}
    token = {
        "missing": lambda: None,
        "quiz profile": lambda: signed_token({**claims, "type": "quiz_profile"}),
        "refresh": lambda: security.create_refresh_token(claims),
        "expired": lambda: security.create_access_token(claims, timedelta(minutes=-5)),
        "malformed": lambda: "not-a-jwt",
        "deleted account": lambda: security.create_access_token({"user_id": 999_999}),
    }[kind]()
    response = site.delete(*quiz, headers={} if token is None else {"Authorization": f"Bearer {token}"})
    assert response.status_code == 401
    assert site.saved() == {quiz}


@both_sides
def test_not_cached_logged_or_held(site, side, caplog, capfd):
    quiz = site.add(side, answers={"synthetic_question": "synthetic private answer"})
    site.app.held.clear()
    caplog.set_level(logging.DEBUG)
    caplog.clear()
    capfd.readouterr()
    responses = [site.delete(*quiz), site.delete(*quiz)]
    assert [response.status_code for response in responses] == [200, 404]
    assert [response.headers.get("Cache-Control") for response in responses] == ["no-store", "no-store"]
    assert set(site.app.held) == {0}, "a connection was still held as a response ended"
    logged = " ".join(f"{record.getMessage()} {vars(record)}" for record in caplog.records) + "".join(capfd.readouterr())
    assert [value for value in ("eyJ", "synthetic private answer", "synthetic_owner") if value in logged] == []

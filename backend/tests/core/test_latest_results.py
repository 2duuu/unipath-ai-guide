"""The comparison that an account keeps after the full quiz.

Contract: "Results that stay" in docs/contracts.md; decision: docs/decisions/0015-results-that-stay.md.
The snapshots come from a real full quiz; altered ones hold the same results.
"""
import json
import logging
import re
from datetime import datetime, timedelta, timezone

import pytest

from app.core import security
from app.db.database import ProgramDB, SessionLocal, StudentProfileDB, UniversityDB
from tests.core.access_contract import (
    changed,
    expired_snapshot,
    move_clock,
    results_in as _results_in,
    server_with_key,
    snapshot_of,
)
from tests.core.quiz_profile_tokens import signed_token
from tests.core.synthetic_backend import ObservedApp, temporary_database
from tests.core.test_full_quiz_style_location import _add
from tests.core.test_program_comparison import ANSWERS, submit_full_quiz

URL = "/api/quiz/latest-results"
EXPORT = "/api/exports/comparison"
TOTAL = 12
SHOWN = 10
METHODS = ["PUT", "GET", "DELETE"]
NOTHING = {"saved_at": None, "comparison": None, "snapshot": None}
BAD_SNAPSHOT = {"detail": "These results are invalid or have expired"}
# In the answers of the first quiz only, so it must not be anywhere in what is saved.
FREE_TEXT = "synthetic private wish"


class Student:
    def __init__(self, client, username):
        self.client = client
        with SessionLocal() as db:
            account = StudentProfileDB(
                username=username, email=f"{username}@example.com", package_tier="decision_clarity")
            db.add(account)
            db.commit()
            self.id = account.id
        self.headers = {"Authorization": f"Bearer {security.create_access_token({'user_id': self.id})}"}

    def send(self, method, body=None, headers=None):
        return self.client.request(method, URL, json=body, headers=self.headers if headers is None else headers)

    def save(self, snapshot):
        response = self.send("PUT", {"snapshot": snapshot})
        assert response.status_code == 200, response.text
        assert set(response.json()) == {"saved_at", "comparison"}
        return response.json()["saved_at"]

    def saved(self):
        response = self.send("GET")
        assert response.status_code == 200, response.text
        assert set(response.json()) == set(NOTHING)
        return response.json()


class Site:
    """Two accounts, and the results of two full quizzes that nobody has saved yet."""

    def __init__(self, database):
        self.database = database
        self.app = ObservedApp(database)
        self.client = self.app.client()
        for number in range(1, TOTAL + 1):
            _add(f"Synthetic program {number}", university={"website": "https://example.com"},
                 theory_practice_balance=["pure_theory", "balanced", "applied_science"][number % 3])
        self.owner = Student(self.client, "synthetic_owner")
        self.other = Student(self.client, "synthetic_other")
        quick, full = ANSWERS
        self.first = submit_full_quiz(self.client, quick, {**full, "generic_focus": FREE_TEXT})
        self.second = submit_full_quiz(self.client, {**quick, "learning_style": "theoretical"}, full)
        assert self.first["comparison"] != self.second["comparison"]
        self.app.held.clear()

    def row_counts(self):
        return {table: len(rows) for table, rows in self.database.rows().items()}


@pytest.fixture
def site(tmp_path):
    with temporary_database(tmp_path / "latest.db") as database:
        yield Site(database)


def _result(response):
    return response.status_code, response.json()


# --- Saving and loading ---


def test_an_account_without_results_gets_nothing(site):
    assert site.owner.saved() == NOTHING


def test_saved_results_are_what_the_student_saw(site):
    before = datetime.now(timezone.utc) - timedelta(seconds=2)
    saved_at = site.owner.save(site.first["snapshot"])
    saved = site.owner.saved()

    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?Z", saved_at)
    assert before <= datetime.fromisoformat(saved_at.replace("Z", "+00:00")) <= datetime.now(timezone.utc)
    assert saved["saved_at"] == saved_at
    assert saved["comparison"] == site.first["comparison"]
    assert (saved["comparison"]["total"], len(saved["comparison"]["programs"])) == (TOTAL, SHOWN)
    # All matched programs, also those that are not shown.
    assert _results_in(saved["snapshot"]) == _results_in(site.first["snapshot"])


def test_the_loaded_snapshot_works_in_an_export(site):
    site.owner.save(site.first["snapshot"])
    body = {"format": "xlsx", "snapshot": site.owner.saved()["snapshot"]}
    response = site.client.post(EXPORT, json=body, headers=site.owner.headers)
    assert response.status_code == 200, response.text
    assert response.json()["programs"] == _results_in(site.first["snapshot"])["programs"]


def test_each_load_makes_a_snapshot_for_24_hours(site, monkeypatch):
    results = _results_in(site.first["snapshot"])
    # The saved snapshot has a minute left. The loaded one still works a day later.
    site.owner.save(expired_snapshot(results, monkeypatch, timedelta(hours=23, minutes=59)))
    fresh = site.owner.saved()["snapshot"]
    for later, expected in ((timedelta(hours=23, minutes=55), results), (timedelta(hours=24, minutes=1), None)):
        with monkeypatch.context() as patch:
            move_clock(patch, later)
            assert security.verify_results_snapshot(fresh) == expected, later


def test_saved_results_stay_as_they_were_when_the_catalog_changes(site):
    site.owner.save(site.first["snapshot"])
    with SessionLocal() as db:
        db.query(ProgramDB).update({"name": "Renamed", "duration_years": 9, "theory_practice_balance": None})
        db.query(UniversityDB).update({"city": "Moved", "website": None})
        db.delete(db.get(ProgramDB, site.first["comparison"]["programs"][0]["program_id"]))
        db.commit()
    saved = site.owner.saved()
    assert saved["comparison"] == site.first["comparison"]
    assert _results_in(saved["snapshot"]) == _results_in(site.first["snapshot"])


def test_new_results_replace_the_earlier_ones_in_one_row(site):
    empty = site.row_counts()
    earlier = site.owner.save(site.first["snapshot"])
    one = site.row_counts()
    later = site.owner.save(site.second["snapshot"])

    assert sorted(one[table] - empty[table] for table in empty)[-2:] == [0, 1]
    assert site.row_counts() == one
    assert later >= earlier
    saved = site.owner.saved()
    assert (saved["saved_at"], saved["comparison"]) == (later, site.second["comparison"])


def test_results_with_another_schema_version_are_not_loaded(site):
    site.owner.save(snapshot_of({**_results_in(site.first["snapshot"]), "schema_version": "0"}))
    assert site.owner.saved() == NOTHING
    # The next quiz replaces them.
    site.owner.save(site.second["snapshot"])
    assert site.owner.saved()["comparison"] == site.second["comparison"]


# --- Deleting ---


def test_delete_removes_the_row_and_says_whether_there_was_one(site):
    empty = site.row_counts()
    assert _result(site.owner.send("DELETE")) == (200, {"deleted": False})
    site.owner.save(site.first["snapshot"])
    assert _result(site.owner.send("DELETE")) == (200, {"deleted": True})
    assert site.row_counts() == empty
    assert site.owner.saved() == NOTHING
    assert _result(site.owner.send("DELETE")) == (200, {"deleted": False})


# --- Ownership and signing in ---


def test_accounts_never_see_or_change_each_others_results(site):
    site.owner.save(site.first["snapshot"])
    assert site.other.saved() == NOTHING
    assert _result(site.other.send("DELETE")) == (200, {"deleted": False})
    site.other.save(site.second["snapshot"])

    assert site.owner.saved()["comparison"] == site.first["comparison"]
    assert site.other.saved()["comparison"] == site.second["comparison"]
    assert _result(site.other.send("DELETE")) == (200, {"deleted": True})
    assert site.owner.saved()["comparison"] == site.first["comparison"]


@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize("kind", ["missing", "snapshot", "quiz profile", "refresh", "expired", "malformed"])
def test_only_an_access_token_signs_in(site, method, kind):
    site.owner.save(site.first["snapshot"])
    claims = {"user_id": site.owner.id, "profile_id": site.owner.id}
    token = {
        "missing": lambda: None,
        "snapshot": lambda: site.first["snapshot"],
        "quiz profile": lambda: signed_token({**claims, "type": "quiz_profile"}),
        "refresh": lambda: security.create_refresh_token(claims),
        "expired": lambda: security.create_access_token(claims, timedelta(minutes=-5)),
        "malformed": lambda: "not-a-jwt",
    }[kind]()
    headers = {} if token is None else {"Authorization": f"Bearer {token}"}
    body = {"snapshot": site.second["snapshot"]} if method == "PUT" else None

    response = site.owner.send(method, body, headers)
    assert response.status_code == 401
    assert "comparison" not in response.text
    assert site.owner.saved()["comparison"] == site.first["comparison"]


@pytest.mark.parametrize("method", METHODS)
@pytest.mark.parametrize("reused", [False, True], ids=["gone", "id-reused-by-a-quiz-profile"])
def test_a_deleted_account_is_signed_out(site, method, reused):
    with SessionLocal() as db:
        db.delete(db.get(StudentProfileDB, site.owner.id))
        db.commit()
        if reused:
            db.add(StudentProfileDB(id=site.owner.id, name="Anonymous"))
            db.commit()
    body = {"snapshot": site.first["snapshot"]} if method == "PUT" else None
    assert site.owner.send(method, body).status_code == 401


# --- Refused snapshots ---


@pytest.mark.parametrize("kind", [
    "malformed", "not ASCII", "expired", "wrong key", "changed content", "signed the old way", "quiz profile token",
    "access token", "1,000,000 characters",
])
def test_unusable_snapshots_change_nothing(site, kind, monkeypatch):
    site.owner.save(site.first["snapshot"])
    before = site.database.rows()
    results = _results_in(site.second["snapshot"])
    snapshot = {
        "malformed": lambda: "not-a-jwt",
        "not ASCII": lambda: "ășț",
        "expired": lambda: expired_snapshot(results, monkeypatch),
        "wrong key": lambda: server_with_key("a-different-synthetic-key-of-32-chars", monkeypatch).create_results_snapshot(results),
        "changed content": lambda: changed(site.second["snapshot"]),
        "signed the old way": lambda: signed_token({"type": "results_snapshot", "results": results}),
        "quiz profile token": lambda: signed_token({"type": "quiz_profile", "profile_id": 1, "results": results}),
        "access token": lambda: site.owner.headers["Authorization"].removeprefix("Bearer "),
        "1,000,000 characters": lambda: "x" * 1_000_000,
    }[kind]()
    assert _result(site.owner.send("PUT", {"snapshot": snapshot})) == (400, BAD_SNAPSHOT)
    assert site.database.rows() == before


@pytest.mark.parametrize("change", [
    {"snapshot": None}, {"snapshot": 5}, {"snapshot": ""}, {"snapshot": "x" * 1_000_001},
    {"answers": {"stem_focus": "data_science"}}, {"comparison": {"programs": []}}, {"account_id": 2},
    {"profile_token": "synthetic"},
], ids=lambda change: json.dumps(change)[:40])
def test_invalid_bodies_change_nothing(site, change):
    site.owner.save(site.first["snapshot"])
    before = site.database.rows()
    assert site.owner.send("PUT", {"snapshot": site.second["snapshot"], **change}).status_code == 422
    assert site.owner.send("PUT", {}).status_code == 422
    assert site.database.rows() == before


# --- Privacy ---


def test_only_the_comparison_is_saved(site):
    before = site.database.rows()
    site.owner.save(site.first["snapshot"])
    after = site.database.rows()

    changed = {table: [row for row in rows if row not in before[table]] for table, rows in after.items()}
    (row,) = [row for rows in changed.values() for row in rows]
    text = str(row)
    assert "Synthetic program 1" in text  # not a token, which would hide what it holds
    questions = {question for answers in ANSWERS for question in answers} | {"generic_focus"}
    # "learning_style" is also the name of a part of the index.
    private = [FREE_TEXT, "profile_token", "answers", *(questions - {"learning_style"})]
    assert [value for value in private if value in text] == []


def test_responses_are_not_cached(site):
    responses = [
        site.owner.send("GET"), site.owner.send("DELETE"),
        site.owner.send("PUT", {"snapshot": "not-a-jwt"}),
        site.owner.send("PUT", {"snapshot": site.first["snapshot"]}),
        site.owner.send("GET"), site.owner.send("DELETE"),
    ]
    assert [response.status_code for response in responses] == [200, 200, 400, 200, 200, 200]
    assert [response.headers.get("Cache-Control") for response in responses] == ["no-store"] * len(responses)


def test_nothing_is_logged_and_no_connection_is_held(site, caplog, capfd):
    caplog.set_level(logging.DEBUG)
    caplog.clear()
    capfd.readouterr()
    snapshot = site.first["snapshot"]
    site.owner.save(snapshot)
    fresh = site.owner.saved()["snapshot"]
    assert site.owner.send("PUT", {"snapshot": snapshot[:-9]}).status_code == 400
    assert site.owner.send("PUT", {"snapshot": snapshot, "synthetic": 1}).status_code == 422
    assert site.owner.send("GET", headers={}).status_code == 401
    assert site.owner.send("DELETE").status_code == 200

    assert set(site.app.held) == {0}, "a connection was still held as a response ended"
    logged = " ".join(f"{record.getMessage()} {vars(record)}" for record in caplog.records)
    logged += "".join(capfd.readouterr())
    private = ["eyJ", "gAAAA", snapshot[-9:], fresh[-9:], "Synthetic program", FREE_TEXT, "synthetic_owner", "field_interest"]
    assert [value for value in private if value in logged] == []

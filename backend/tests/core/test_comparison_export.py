"""The export of the full quiz results, for every signed-in account.

Contract: "Program comparison and exports" in docs/contracts.md, with docs/decisions/0040-two-packages.md. The snapshot comes from a real
full quiz; altered ones hold the same results.
"""
import json
import logging
from datetime import timedelta
from pathlib import Path

import pytest

from app.core import packages, security
from app.db.database import ProgramDB, SessionLocal, StudentProfileDB, UniversityDB
from tests.core.access_contract import FREE_TIERS, PAID_TIERS, changed, expired_snapshot, results_in, server_with_key, snapshot_of
from tests.core.quiz_profile_tokens import signed_token
from tests.core.synthetic_backend import ObservedApp, temporary_database
from tests.core.test_full_quiz_style_location import _add
from tests.core.test_program_comparison import (
    ANSWERS,
    HIDDEN_PROGRAM,
    HIDDEN_UNIVERSITY,
    PROGRAM_KEYS,
    assert_nothing_hidden_is_shown,
    compared,
    submit_full_quiz,
)

EXPORT = "/api/exports/comparison"
TOTAL = 12
BAD_SNAPSHOT = {"detail": "These results are invalid or have expired"}
NOT_FOUND = {"detail": "Program not found in these results"}
TEXTS = Path(__file__).resolve().parents[3] / "frontend" / "src" / "lib" / "comparisonLimits.json"
TOO_MANY = {"detail": "Your package does not include this many programs"}
LIMITS = {
    "free": {"at_once": 2, "in_total": 5},
    "application_prep": {"at_once": 3, "in_total": None}, "guided_support": {"at_once": 3, "in_total": None},
}


class Exporter:
    """An account, and the results of an anonymous student who took the quizzes."""

    def __init__(self, database):
        self.database = database
        self.app = ObservedApp(database)
        self.client = self.app.client()
        for number in range(1, TOTAL + 1):
            _add(f"Synthetic program {number}", university={"website": "https://example.com", **HIDDEN_UNIVERSITY},
                 **HIDDEN_PROGRAM, theory_practice_balance=["pure_theory", "balanced", "applied_science"][number % 3])
        with SessionLocal() as db:
            account = StudentProfileDB(
                username="synthetic_owner", email="owner@example.com", package_tier="free")
            db.add(account)
            db.commit()
            self.account_id = account.id
        self.headers = {"Authorization": f"Bearer {security.create_access_token({'user_id': self.account_id})}"}
        self.results = submit_full_quiz(self.client, *ANSWERS)
        self.snapshot = self.results.get("snapshot", "")
        self.app.held.clear()

    def set_tier(self, tier):
        with SessionLocal() as db:
            db.get(StudentProfileDB, self.account_id).package_tier = tier
            db.commit()

    def send(self, body=None, headers=None, **changes):
        """An Excel export, unless `body` or `changes` say otherwise."""
        body = {"format": "xlsx", "snapshot": self.snapshot, **changes} if body is None else body
        return self.client.post(EXPORT, json=body, headers=self.headers if headers is None else headers)

    def export(self, **changes):
        response = self.send(**changes)
        assert response.status_code == 200, response.text
        return response.json()


@pytest.fixture
def exporter(tmp_path):
    with temporary_database(tmp_path / "exports.db") as database:
        yield Exporter(database)


def _result(response):
    return response.status_code, response.json()


# --- What an export contains ---


def test_excel_has_every_matched_program_by_rank(exporter):
    data = exporter.export()
    assert set(data) == {"schema_version", "scoring_version", "format", "total", "programs"}
    assert (data["schema_version"], data["scoring_version"], data["format"]) == ("1", "full-quiz-3", "xlsx")
    assert data["total"] == TOTAL
    assert [program["rank"] for program in data["programs"]] == list(range(1, TOTAL + 1))
    assert len({program["program_id"] for program in data["programs"]}) == TOTAL
    scores = [program["match_score"] for program in data["programs"]]
    assert scores == sorted(scores, reverse=True)
    assert all(set(program) == PROGRAM_KEYS for program in data["programs"])
    # Exactly what the student saw.
    assert data["programs"][:10] == compared(exporter.results)
    assert_nothing_hidden_is_shown(data)


@pytest.mark.parametrize("ranks", [[12, 1, 7, 3], [11], list(range(TOTAL, 0, -1))], ids=["four", "one", "all"])
def test_pdf_has_the_chosen_programs_by_rank(exporter, ranks):
    exporter.set_tier("application_prep")
    by_rank = {program["rank"]: program for program in exporter.export()["programs"]}
    data = exporter.export(format="pdf", program_ids=[by_rank[rank]["program_id"] for rank in ranks])
    assert (data["format"], data["total"]) == ("pdf", TOTAL)
    assert data["programs"] == [by_rank[rank] for rank in sorted(ranks)]


def test_export_keeps_what_the_student_saw_when_the_catalog_changes(exporter):
    before = exporter.export()
    with SessionLocal() as db:
        db.query(ProgramDB).update({"name": "Renamed", "duration_years": 9, "theory_practice_balance": None})
        db.query(UniversityDB).update({"city": "Moved", "website": None})
        db.delete(db.get(ProgramDB, before["programs"][0]["program_id"]))
        db.commit()
    assert exporter.export() == before


def test_results_from_before_a_scoring_change_keep_their_version(exporter):
    """A snapshot lives for a day, so a student can still export one from before an update."""
    snapshot = snapshot_of({**results_in(exporter.snapshot), "scoring_version": "full-quiz-2"})
    program_id = compared(exporter.results)[0]["program_id"]
    for choice in ({}, {"format": "pdf", "program_ids": [program_id]}):
        current, earlier = exporter.export(**choice), exporter.export(snapshot=snapshot, **choice)
        assert earlier == {**current, "scoring_version": "full-quiz-2"}


def test_no_matches_can_still_be_exported(exporter):
    snapshot = submit_full_quiz(exporter.client, {"fields_of_interest": ["other"]})["snapshot"]
    data = exporter.export(snapshot=snapshot)
    assert (data["total"], data["programs"]) == (0, [])
    assert _result(exporter.send(snapshot=snapshot, format="pdf", program_ids=[1])) == (404, NOT_FOUND)


# --- Who may export ---


@pytest.mark.parametrize("tier", [*FREE_TIERS, *PAID_TIERS])
def test_every_account_can_export(exporter, tier):
    exporter.set_tier(tier)
    assert exporter.export()["total"] == TOTAL
    first = compared(exporter.results)[0]
    assert exporter.export(format="pdf", program_ids=[first["program_id"]])["programs"] == [first]


def test_the_website_has_the_same_limits():
    assert json.loads(TEXTS.read_text("utf-8")) == LIMITS
    assert {packages.PackageTier(tier).value: limits for tier, limits in packages.COMPARISON_LIMITS.items()} == LIMITS


@pytest.mark.parametrize("tier", FREE_TIERS)
def test_a_pdf_without_a_package_has_at_most_two_programs(exporter, tier):
    exporter.set_tier(tier)
    ids = [program["program_id"] for program in compared(exporter.results)]
    assert len(exporter.export(format="pdf", program_ids=ids[:2])["programs"]) == 2
    assert _result(exporter.send(format="pdf", program_ids=ids[:3])) == (403, TOO_MANY)
    # Excel holds the whole list for everyone.
    assert len(exporter.export()["programs"]) == TOTAL


@pytest.mark.parametrize("tier", PAID_TIERS)
def test_a_pdf_with_a_package_has_more_programs_than_are_compared(exporter, tier):
    exporter.set_tier(tier)
    ids = [program["program_id"] for program in exporter.export()["programs"]]
    assert len(exporter.export(format="pdf", program_ids=ids)["programs"]) == TOTAL


@pytest.mark.parametrize("tier", [*FREE_TIERS, *PAID_TIERS])
def test_package_info_lists_the_export(exporter, tier):
    exporter.set_tier(tier)
    response = exporter.client.get("/api/user/package-info", headers=exporter.headers)
    assert response.status_code == 200, response.text
    assert "comparison_export" in response.json()["features"]


@pytest.mark.parametrize("kind", ["missing", "snapshot", "quiz profile", "refresh", "expired", "malformed"])
def test_only_an_access_token_signs_in(exporter, kind):
    claims = {"user_id": exporter.account_id, "profile_id": exporter.account_id}
    token = {
        "missing": lambda: None,
        "snapshot": lambda: exporter.snapshot,
        "quiz profile": lambda: signed_token({**claims, "type": "quiz_profile"}),
        "refresh": lambda: security.create_refresh_token(claims),
        "expired": lambda: security.create_access_token(claims, timedelta(minutes=-5)),
        "malformed": lambda: "not-a-jwt",
    }[kind]()
    headers = {} if token is None else {"Authorization": f"Bearer {token}"}
    assert exporter.send(headers=headers).status_code == 401


@pytest.mark.parametrize("reused", [False, True], ids=["gone", "id-reused-by-a-quiz-profile"])
def test_a_deleted_account_is_signed_out(exporter, reused):
    with SessionLocal() as db:
        db.delete(db.get(StudentProfileDB, exporter.account_id))
        db.commit()
        if reused:
            db.add(StudentProfileDB(id=exporter.account_id, name="Anonymous", package_tier="free"))
            db.commit()
    assert exporter.send().status_code == 401


# --- Refused requests ---

STEPS = [
    # Each request also has every later problem in the list.
    ("signed out", 401, None),
    ("invalid body", 422, None),
    ("too many programs", 403, TOO_MANY),
    ("bad snapshot", 400, BAD_SNAPSHOT),
    ("unknown program", 404, NOT_FOUND),
]


@pytest.mark.parametrize("step", range(len(STEPS)), ids=[name for name, *_ in STEPS])
def test_checks_run_in_the_documented_order(exporter, step):
    problems = {name for name, *_ in STEPS[step:]}
    response = exporter.send(
        headers={} if "signed out" in problems else None,
        format="docx" if "invalid body" in problems else "pdf",
        snapshot="not-a-jwt" if "bad snapshot" in problems else exporter.snapshot,
        program_ids=[compared(exporter.results)[0]["program_id"], 999_999, *([999_998] if "too many programs" in problems else [])],
    )
    _, status, body = STEPS[step]
    assert response.status_code == status
    assert body is None or response.json() == body


PDF = {"format": "pdf", "snapshot": "not-a-jwt"}
XLSX = {"format": "xlsx", "snapshot": "not-a-jwt"}


@pytest.mark.parametrize("body", [
    {}, [], {"format": "xlsx"}, {"snapshot": "not-a-jwt"}, {**XLSX, "format": "docx"}, {**XLSX, "format": "XLSX"},
    {**XLSX, "snapshot": 5}, {**XLSX, "snapshot": None}, {**XLSX, "snapshot": "x" * 1_500_001},
    {**XLSX, "program_ids": [1]}, {**XLSX, "program_ids": []}, {**XLSX, "programs": []},
    PDF, *[{**PDF, "program_ids": ids} for ids in (
        None, [], 1, [1, 1], list(range(1, 52)), [True], ["1"], [1.0], [None])],
], ids=lambda body: json.dumps(body)[:60])
def test_invalid_body(exporter, body):
    assert exporter.send(body).status_code == 422


def test_the_limits_themselves_are_allowed(exporter):
    assert _result(exporter.send({**XLSX, "snapshot": "x" * 1_500_000})) == (400, BAD_SNAPSHOT)
    exporter.set_tier("application_prep")
    assert _result(exporter.send({**PDF, "program_ids": list(range(1, 51))})) == (400, BAD_SNAPSHOT)


@pytest.mark.parametrize("kind", [
    "malformed", "not ASCII", "expired", "wrong key", "cut off", "changed content", "signed the old way",
    "quiz profile token", "access token",
])
def test_unusable_snapshots(exporter, kind, monkeypatch):
    results = results_in(exporter.snapshot)
    snapshot = {
        "malformed": lambda: "not-a-jwt",
        "not ASCII": lambda: "ășț",
        "expired": lambda: expired_snapshot(results, monkeypatch),
        "wrong key": lambda: server_with_key("a-different-synthetic-key-of-32-chars", monkeypatch).create_results_snapshot(results),
        "cut off": lambda: exporter.snapshot[:-9],
        "changed content": lambda: changed(exporter.snapshot),
        "signed the old way": lambda: signed_token({"type": "results_snapshot", "results": results}),
        "quiz profile token": lambda: signed_token({"type": "quiz_profile", "profile_id": 1, "results": results}),
        "access token": lambda: exporter.headers["Authorization"].removeprefix("Bearer "),
    }[kind]()
    assert _result(exporter.send(snapshot=snapshot)) == (400, BAD_SNAPSHOT)
    # A new snapshot of the same results works.
    assert exporter.send(snapshot=snapshot_of(results)).status_code == 200


# --- Privacy ---


def _all_outcomes(exporter):
    """Send a request for every status and return the responses by status."""
    responses = [
        exporter.send(), exporter.send(snapshot=exporter.snapshot[:-9]), exporter.send(headers={}),
        exporter.send(format="pdf", program_ids=[999_999]), exporter.send(format="pdf"),
        exporter.send(format="pdf", program_ids=[1, 2, 3]),
    ]
    found = {response.status_code: response for response in responses}
    assert set(found) == {200, 400, 401, 403, 404, 422}
    return found


def test_responses_are_not_cached(exporter):
    responses = _all_outcomes(exporter)
    for status in (200, 400, 403, 404):
        assert responses[status].headers.get("Cache-Control") == "no-store", status


def test_nothing_is_stored_logged_or_held(exporter, caplog, capfd):
    before = exporter.database.rows()
    caplog.set_level(logging.DEBUG)
    caplog.clear()

    _all_outcomes(exporter)

    assert exporter.database.rows() == before
    assert set(exporter.app.held) == {0}, "a connection was still held as a response ended"
    logged = " ".join(f"{record.getMessage()} {vars(record)}" for record in caplog.records)
    logged += "".join(capfd.readouterr())
    private = ["eyJ", exporter.snapshot[-9:], "Synthetic program", "owner@example.com", "synthetic_owner"]
    assert [value for value in private if value in logged] == []

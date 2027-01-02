"""Version 2's results, which are complete for everyone, signed out included.

Contract: docs/decisions/0040-two-packages.md. Version 1 and the snapshot are in tests/core/test_open_comparison.py.
"""
from datetime import timedelta

import pytest

from app.core import security
from app.db.database import SessionLocal, StudentProfileDB
from tests.core.access_contract import (
    FREE_TIERS,
    PAID_TIERS,
    assert_complete,
    results_in,
    set_tier,
    sign_in,
    without_secrets,
)
from tests.quiz_v2.helpers import add_university, answer_list, ok, program
from tests.quiz_v2.test_scoring import EXAMPLE_DETAILS, EXAMPLE_FULL, EXAMPLE_QUICK

LATEST, EXPORT = "/api/quiz/latest-results", "/api/exports/comparison"
SIGNED_OUT = {}


@pytest.fixture
def catalog(database):
    """A program with most parts known, a bad match, and one without a score."""
    add_university(1, program(1, EXAMPLE_DETAILS), program(2, {
        **EXAMPLE_DETAILS, "quiz_field": "computing_it", "specializations": [], "subjects": ["art"], "activities": ["writing"],
        "theory_practice": "pure_theory", "career_goals": ["public_sector"], "teaching_formats": ["laboratory"],
        "class_size": "large", "dorm": False, "city_population": 5000,
    }))
    add_university(2, program(3, {"quiz_field": "computing_it", "class_size": "small"}))


def _quick(student, account):
    return student.quick(EXAMPLE_QUICK, headers=account)


@pytest.fixture
def take(student, catalog):
    """Submits the same full quiz again, as whoever `account` signs in."""
    session = student.start(EXAMPLE_QUICK)

    def submit(account):
        return ok(student.client.post(
            "/api/submit/extended", headers={**session, **account}, json={"answers": answer_list(EXAMPLE_FULL)}))
    return submit


# --- Submitting a quiz ---


def test_both_quizzes_give_everyone_the_points_of_every_part(student, take):
    """Signed out, free, and every package that an account can have: the same answer."""
    for submit in (lambda account: _quick(student, account), take):
        signed_out = submit(SIGNED_OUT)
        assert signed_out["matches"] and signed_out["unranked"]
        assert_complete(signed_out)
        for result in [*signed_out["matches"], *signed_out["unranked"]]:
            for component in result["components"]:
                assert set(component) == {"id", "group", "points", "max_points", "status"}
        for tier in [*FREE_TIERS, *PAID_TIERS]:
            assert without_secrets(submit(sign_in(tier))) == without_secrets(signed_out), tier


def test_a_signed_out_students_points_add_up_to_the_score(take):
    """The design's example: 10 of 14 parts known."""
    [result] = [found for found in take(SIGNED_OUT)["matches"] if found["program_id"] == 1]
    assert (result["rank"], result["match_score"], result["coverage"]) == (
        1, pytest.approx(79.375), {"known": 10, "answered": 14})
    scored = [found for found in result["components"] if found["status"] == "scored"]
    assert len(scored) == 10
    points, maximum = (sum(found[key] for found in scored) for key in ("points", "max_points"))
    assert 100 * points / maximum == pytest.approx(79.375)


def test_the_results_and_their_comparison_agree(take):
    body = take(SIGNED_OUT)
    results = {found["program_id"]: found for found in [*body["matches"], *body["unranked"]]}
    assert list(results) == [found["program_id"] for found in body["comparison"]["programs"]]
    for found in body["comparison"]["programs"]:
        for key in ("components", "rank", "match_score", "coverage"):
            assert found[key] == results[found["program_id"]][key], key
    assert results_in(body["snapshot"])["programs"] == body["comparison"]["programs"]


BAD_SIGN_INS = {
    "malformed": lambda id: "Bearer not-a-jwt",
    "not ASCII": lambda id: "Bearer ășț".encode(),
    "expired": lambda id: f"Bearer {security.create_access_token({'user_id': id}, timedelta(minutes=-5))}",
    "refresh token": lambda id: f"Bearer {security.create_refresh_token({'user_id': id})}",
    "deleted account": lambda id: f"Bearer {security.create_access_token({'user_id': 999_999})}",
    "no account number": lambda id: f"Bearer {security.create_access_token({'user_id': str(id)})}",
    "empty": lambda id: "Bearer ",
    "another scheme": lambda id: "Basic c3ludGhldGlj",
}


@pytest.mark.parametrize("kind", BAD_SIGN_INS)
def test_a_bad_sign_in_never_loses_a_finished_full_quiz(student, take, kind):
    full = take(student.account)
    account = security.decode_token(student.account["Authorization"].split()[1])["user_id"]
    body = take({"Authorization": BAD_SIGN_INS[kind](account)})
    assert without_secrets(body) == without_secrets(full)
    assert_complete(body)
    assert results_in(body["snapshot"]) == results_in(full["snapshot"])
    with SessionLocal() as db:
        assert db.get(StudentProfileDB, body["profile_id"]).quiz_answers["specialization"] == "software"


# --- The results in the account, and the files ---


def test_results_of_a_signed_out_student_are_saved_and_read_complete(student, take):
    """With every package; a change of package changes nothing in them."""
    body, account = take(SIGNED_OUT), sign_in("free")
    saved = ok(student.client.put(LATEST, headers=account, json={"snapshot": body["snapshot"]}))
    assert (set(saved), saved["comparison"]) == ({"saved_at", "comparison"}, body["comparison"])
    for tier in [*FREE_TIERS, *PAID_TIERS]:
        set_tier(account, tier)
        loaded = ok(student.client.get(LATEST, headers=account))
        assert (loaded["saved_at"], loaded["comparison"]) == (saved["saved_at"], body["comparison"]), tier
        assert_complete(loaded)
        assert results_in(loaded["snapshot"]) == results_in(body["snapshot"])


def test_the_files_need_an_account_and_no_package(student, take):
    results = take(SIGNED_OUT)
    body = {"format": "xlsx", "snapshot": results["snapshot"]}
    assert student.client.post(EXPORT, json=body).status_code == 401
    for tier in ("free", "decision_clarity"):
        data = ok(student.client.post(EXPORT, json=body, headers=sign_in(tier)))
        assert data["programs"] == results["comparison"]["programs"]

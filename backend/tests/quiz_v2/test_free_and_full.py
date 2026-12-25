"""Version 2's results for a free student and for one with the full comparison.

Contract: docs/decisions/0027-free-and-full-comparison.md. A basic answer is compared as a whole with
what the complete answer to the same quiz allows, so a leak anywhere in it fails. Version 1 and the
snapshot are in tests/core/test_free_and_full.py.
"""
from datetime import timedelta

import pytest

from app.core import security
from app.db.database import SessionLocal, StudentProfileDB
from tests.core.access_contract import (
    FREE_TIERS,
    FULL_TIERS,
    assert_no_points_but_the_open_ones,
    basic_comparison,
    basic_of,
    dictionaries,
    fit_of,
    results_in,
    set_tier,
    sign_in,
    without_secrets,
)
from tests.quiz_v2.helpers import add_university, answer_list, ok, only, part, program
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


def _assert_basic(body, full):
    assert without_secrets(body) == basic_of(full)
    assert_no_points_but_the_open_ones(body)


# --- Submitting a quiz ---


@pytest.mark.parametrize("tier", ["signed out", *FREE_TIERS])
def test_both_quizzes_give_a_free_student_the_basic_answer(student, take, tier):
    account = SIGNED_OUT if tier == "signed out" else sign_in(tier)
    for submit in (lambda who: _quick(student, who), take):
        full, basic = submit(student.account), submit(account)
        assert full["matches"] and full["unranked"]
        _assert_basic(basic, full)


@pytest.mark.parametrize("tier", FULL_TIERS)
def test_both_quizzes_give_every_paid_package_the_complete_answer(student, take, tier):
    account = sign_in(tier)
    for body in (_quick(student, account), take(account)):
        assert body["access"] == "full"
        assert not [found for found in dictionaries(body) if "locked" in found or "fit" in found]
        for result in [*body["matches"], *body["unranked"]]:
            for component in result["components"]:
                assert set(component) == {"id", "group", "points", "max_points", "status"}
                assert component["max_points"] is not None
                assert (component["points"] is None) == (component["status"] != "scored")
    assert body["comparison"]["access"] == "full"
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
    account = security.decode_token(student.account["Authorization"].split()[1])["user_id"]  # has the package
    body = take({"Authorization": BAD_SIGN_INS[kind](account)})
    _assert_basic(body, full)
    assert results_in(body["snapshot"]) == results_in(full["snapshot"])
    with SessionLocal() as db:
        assert db.get(StudentProfileDB, body["profile_id"]).quiz_answers["specialization"] == "software"


def test_a_quiz_profiles_number_is_not_an_account_with_a_package(student, take):
    """An access token for a number that a quiz profile has, whatever that row's package says."""
    full = take(student.account)
    with SessionLocal() as db:
        profile = StudentProfileDB(name="Anonymous", package_tier="guided_support")
        db.add(profile)
        db.commit()
        token = security.create_access_token({"user_id": profile.id})
    _assert_basic(take({"Authorization": f"Bearer {token}"}), full)


# --- What is locked, by hand ---


def test_a_basic_answer_in_full(take):
    """The design's example: 10 of 14 parts known."""
    [result] = [found for found in take(SIGNED_OUT)["matches"] if found["program_id"] == 1]
    assert (result["rank"], result["match_score"], result["coverage"]) == (
        1, pytest.approx(79.375), {"known": 10, "answered": 14})
    locked = {"points": None, "max_points": None, "locked": True}
    missing = {"points": None, "max_points": None}
    assert {found.pop("id"): found for found in result["components"]} == {
        "field": {"group": "interests", "status": "scored", "points": 20, "max_points": 20},
        "courses": {"group": "interests", "status": "not_asked", **missing},
        "subjects": {"group": "interests", "status": "scored", **locked},
        "activities": {"group": "interests", "status": "scored", **locked},
        "combine_fields": {"group": "interests", "status": "not_asked", **missing},
        "theory_practice": {"group": "study_style", "status": "scored", **locked},
        "teaching_formats": {"group": "study_style", "status": "unknown", **missing},
        "class_size": {"group": "study_style", "status": "unknown", **missing},
        "career_goal": {"group": "career", "status": "scored", **locked},
        "work_preferences": {"group": "career", "status": "scored", **locked},
        "work_abroad": {"group": "career", "status": "unknown", **missing},
        "cost": {"group": "cost", "status": "scored", **locked},
        "support": {"group": "cost", "status": "unknown", **missing},
        "country": {"group": "location", "status": "scored", **locked},
        "city": {"group": "location", "status": "scored", **locked},
        "grades": {"group": "grades", "status": "scored", **locked},
    }
    # Of the parts with 6 points, the first in the list. Four match, three are named.
    assert result["fit"] == {"matches": ["field", "cost", "activities"], "mismatches": ["city"]}


@pytest.mark.parametrize("cost, expected", [
    (5000, (["cost"], [])), (5500, (["cost"], [])), (5501, ([], ["cost"])), (6250, ([], ["cost"])), (6251, ([], ["cost"])),
], ids=["100%", "exactly 70%", "below 70%", "exactly 40%", "0%"])
def test_the_limits_of_what_matches_and_what_does_not(student, cost, expected):
    add_university(1, program(1, {"tuition_eur": {"eu_eea": 0}, "living_costs_eur": cost}))
    result = only(student.quick({"budget": "up_to_5000"}))
    assert result["fit"] == dict(zip(("matches", "mismatches"), expected))


def test_a_part_in_between_is_in_neither_list(student):
    add_university(1, program(1, {"subjects": ["art"]}))
    result = only(student.quick({"subjects": ["art", "music"]}))
    assert (result["fit"], result["match_score"]) == ({"matches": [], "mismatches": []}, 50)


def test_three_mismatches_are_named_those_with_most_missing_points_first(student):
    """Missing: subjects 8, activities 6, career goal 4, country 4, and none of the points."""
    add_university(1, program(1, {"subjects": ["art"], "activities": ["writing"], "career_goals": ["industry"]}))
    result = only(student.quick({
        "subjects": ["music"], "activities": ["designing_creating"],
        "career_goal": "public_sector", "countries": ["DE"]}))
    assert result["fit"] == {"matches": [], "mismatches": ["subjects", "activities", "career_goal"]}


def test_missing_data_is_never_locked(student, take):
    """In every result, also one without a score, and when the field was not asked."""
    add_university(4, program(5, {"subjects": ["art"]}))
    without_field = student.quick({"subjects": ["art"], "career_goal": "industry"})
    assert {part(found, "field")["status"] for found in without_field["matches"]} == {"not_asked"}
    seen = set()
    for body in (take(SIGNED_OUT), without_field):
        for found in [*body["matches"], *body["unranked"]]:
            for component in found["components"]:
                seen.add(component["status"])
                assert ("locked" in component) == (component["status"] == "scored" and component["id"] != "field")
    assert seen == {"scored", "unknown", "not_asked"}


def test_the_results_and_their_comparison_agree(take):
    body = take(SIGNED_OUT)
    results = {found["program_id"]: found for found in [*body["matches"], *body["unranked"]]}
    assert body["comparison"]["access"] == "basic"
    assert list(results) == [found["program_id"] for found in body["comparison"]["programs"]]
    for found in body["comparison"]["programs"]:
        for key in ("components", "fit", "rank", "match_score", "coverage"):
            assert found[key] == results[found["program_id"]][key], key


# --- The results in the account ---


def _saved(client, account):
    return ok(client.get(LATEST, headers=account))


def _save(client, account, body):
    return ok(client.put(LATEST, headers=account, json={"snapshot": body["snapshot"]}))


@pytest.mark.parametrize("tier", FREE_TIERS)
def test_a_free_account_saves_everything_and_reads_the_basic_part(student, take, tier):
    full, account = take(student.account), sign_in(tier)
    saved = _save(student.client, account, take(account))
    expected = basic_comparison(full["comparison"])
    assert (set(saved), saved["comparison"]) == ({"saved_at", "comparison"}, expected)
    loaded = _saved(student.client, account)
    assert loaded["comparison"] == expected
    assert loaded["saved_at"] == saved["saved_at"]
    assert_no_points_but_the_open_ones(loaded)
    assert results_in(loaded["snapshot"]) == results_in(full["snapshot"])


def test_the_package_counts_from_the_next_request_without_a_new_quiz(student, take):
    """Up, down and up again. What the account keeps stays complete."""
    full, account = take(student.account), sign_in("free")
    basic = basic_comparison(full["comparison"])
    _save(student.client, account, take(account))
    for tier in ("decision_clarity", "free", "guided_support", "synthetic_unknown", "application_prep"):
        set_tier(account, tier)
        expected = full["comparison"] if tier in FULL_TIERS else basic
        assert _saved(student.client, account)["comparison"] == expected, tier


def test_results_from_before_the_package_are_complete_when_saved_after_it(student, take):
    """Also those of a student who was signed out during the quiz."""
    full, basic = take(student.account), take(SIGNED_OUT)
    assert basic["comparison"]["access"] == "basic"
    assert _save(student.client, student.account, basic)["comparison"] == full["comparison"]


def test_a_snapshot_from_before_the_package_exports_everything(student, take):
    full, account = take(student.account), sign_in("free")
    body = {"format": "xlsx", "snapshot": take(account)["snapshot"]}
    refused = student.client.post(EXPORT, json=body, headers=account)
    assert (refused.status_code, refused.json()) == (403, {"detail": "Your package does not include this feature"})
    set_tier(account, "decision_clarity")
    data = ok(student.client.post(EXPORT, json=body, headers=account))
    assert "access" not in data
    assert data["programs"] == full["comparison"]["programs"]


# --- The rule itself ---


def test_the_tests_own_rule_gives_the_documented_lists():
    """`fit_of` is what the answers above are compared with, so it is checked by hand here."""
    def scored(id, points, max_points):
        return {"id": id, "status": "scored", "points": points, "max_points": max_points}

    assert fit_of([
        scored("a", 7, 10), scored("b", 4, 10), scored("c", 5, 10), scored("d", 7, 7), scored("e", 9, 9), scored("f", 7, 8),
        scored("g", 0, 6), scored("h", 0, 9), scored("i", 1, 7), {"id": "j", "status": "unknown", "points": None, "max_points": 9},
    ]) == {"matches": ["e", "a", "d"], "mismatches": ["h", "b", "g"]}

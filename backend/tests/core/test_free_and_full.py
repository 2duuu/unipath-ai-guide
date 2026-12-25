"""Version 1's comparison for a free student and with the package, and the encrypted snapshot of both versions.

Contract: docs/decisions/0027-free-and-full-comparison.md. Version 2's answers are in
tests/quiz_v2/test_free_and_full.py.
"""
import base64
import binascii
import hashlib
import zlib

import jwt
import pytest

from app.core import security
from tests.core.access_contract import (
    FREE_TIERS,
    FULL_TIERS,
    assert_no_points_but_the_open_ones,
    basic_comparison,
    basic_of,
    dictionaries,
    results_in,
    server_with_key,
    set_tier,
    sign_in,
    without_secrets,
)
from tests.core.quiz_profile_tokens import signed_token
from tests.core.test_full_quiz_style_location import _add, site  # noqa: F401
from tests.core.test_program_comparison import ANSWERS, submit_full_quiz

LATEST, EXPORT = "/api/quiz/latest-results", "/api/exports/comparison"
BAD_SNAPSHOT = {"detail": "These results are invalid or have expired"}


@pytest.fixture
def client(site):  # noqa: F811
    for number in range(1, 13):
        _add(f"Synthetic program {number}", university={"website": "https://example.com"}, avg_gpa=3.4,
             theory_practice_balance=["pure_theory", "balanced", "applied_science"][number % 3])
    return site


def _full_quiz(client, account):
    return submit_full_quiz(client, *ANSWERS, account=account)


def _ok(response):
    assert response.status_code == 200, response.text
    return response.json()


# --- Version 1's answers ---


@pytest.mark.parametrize("tier", ["signed out", *FREE_TIERS])
def test_a_free_student_gets_the_points_of_the_field_only(client, tier):
    full = _full_quiz(client, sign_in())
    body = _full_quiz(client, {} if tier == "signed out" else sign_in(tier))
    assert without_secrets(body) == basic_of(full)
    assert set(body) == {"profile_id", "match_type", "matches", "comparison", "snapshot"}  # "access" is in the comparison
    assert_no_points_but_the_open_ones(body)
    for program in body["comparison"]["programs"]:
        assert program["strengths"] and "fit" not in program
        assert [part["id"] for part in program["components"] if "locked" not in part] == ["field"]


@pytest.mark.parametrize("tier", FULL_TIERS)
def test_every_paid_package_gets_all_points(client, tier):
    comparison = _full_quiz(client, sign_in(tier))["comparison"]
    assert comparison["access"] == "full"
    assert not [found for found in dictionaries(comparison) if "locked" in found or "fit" in found]
    for program in comparison["programs"]:
        assert sum(part["points"] for part in program["components"]) == pytest.approx(program["match_score"])


@pytest.mark.parametrize("sign_in_header", ["Bearer not-a-jwt", "Bearer ", "ended"])
def test_a_bad_sign_in_never_loses_a_finished_quiz(client, sign_in_header):
    if sign_in_header == "ended":
        sign_in_header = f"Bearer {signed_token({'type': 'refresh', 'user_id': 1})}"
    full = _full_quiz(client, sign_in())
    body = _full_quiz(client, {"Authorization": sign_in_header})
    assert without_secrets(body) == basic_of(full)


def test_saved_results_follow_the_package_and_stay_complete(client):
    full, account = _full_quiz(client, sign_in())["comparison"], sign_in("free")
    snapshot = _full_quiz(client, account)["snapshot"]
    basic = basic_comparison(full)
    assert _ok(client.put(LATEST, json={"snapshot": snapshot}, headers=account))["comparison"] == basic
    for tier, expected in (("free", basic), ("decision_clarity", full), (None, basic), ("application_prep", full)):
        set_tier(account, tier)
        loaded = _ok(client.get(LATEST, headers=account))
        assert loaded["comparison"] == expected, tier
        assert len(results_in(loaded["snapshot"])["programs"]) == 12


# --- The snapshot ---


def _readings(snapshot):
    """What someone without the key can make of it: the text, its parts, and each one decoded and unpacked."""
    pieces = {snapshot.encode(), *(piece.encode() for piece in snapshot.replace("-", "+").replace("_", "/").split("."))}
    found = set()
    while pieces:
        piece = pieces.pop()
        if piece in found:
            continue
        found.add(piece)
        try:
            pieces.add(base64.b64decode(piece.translate(bytes.maketrans(b"-_", b"+/")) + b"=" * (-len(piece) % 4), validate=True))
        except (binascii.Error, ValueError):
            pass
        for window in (15, 31, -15):  # zlib, gzip and neither header
            try:
                pieces.add(zlib.decompress(piece, window))
            except zlib.error:
                pass
    return found


# From free students up: nobody's browser can read it.
@pytest.mark.parametrize("tier", ["free", "guided_support"])
def test_nothing_in_a_snapshot_can_be_read_without_the_key(client, tier):
    account = sign_in(tier)
    submitted = _full_quiz(client, account)["snapshot"]
    _ok(client.put(LATEST, json={"snapshot": submitted}, headers=account))
    loaded = _ok(client.get(LATEST, headers=account))["snapshot"]
    words = [b"Synthetic program", b"max_points", b"points", b"components", b"full-quiz-3", b"results", b"field"]
    for snapshot in (submitted, loaded):
        with pytest.raises(jwt.InvalidTokenError):
            jwt.decode(snapshot, options={"verify_signature": False})
        for reading in _readings(snapshot):
            assert [word for word in words if word in reading] == []


def test_the_key_is_not_the_servers_secret_itself(client):
    """Its own key: neither the secret nor its plain hash, which another use could also have."""
    from cryptography.fernet import Fernet, InvalidToken

    snapshot = _full_quiz(client, {})["snapshot"].encode()
    secret = security.SECRET_KEY.encode()
    for key in (secret[:32], hashlib.sha256(secret).digest()):
        with pytest.raises(InvalidToken):
            Fernet(base64.urlsafe_b64encode(key)).decrypt(snapshot)


def test_another_process_with_the_same_secret_reads_it_and_one_with_another_does_not(client, monkeypatch):
    """The server can restart, or run several times."""
    snapshot = _full_quiz(client, {})["snapshot"]
    assert snapshot.count(".") == 0, "still a signed token"
    assert server_with_key(security.SECRET_KEY, monkeypatch).verify_results_snapshot(snapshot) == results_in(snapshot)
    assert server_with_key("a-different-synthetic-key-of-32-chars", monkeypatch).verify_results_snapshot(snapshot) is None


def test_the_same_results_give_different_snapshots():
    """So that two students cannot tell that they have the same results."""
    results = {"schema_version": "1", "programs": []}
    assert security.create_results_snapshot(results) != security.create_results_snapshot(results)


def test_a_snapshot_signed_the_old_way_is_refused_like_an_expired_one(client):
    account = sign_in()
    old = signed_token({"type": "results_snapshot", "results": results_in(_full_quiz(client, account)["snapshot"])})
    refused = [client.post(EXPORT, json={"format": "xlsx", "snapshot": old}, headers=account),
               client.put(LATEST, json={"snapshot": old}, headers=account)]
    assert [(response.status_code, response.json()) for response in refused] == [(400, BAD_SNAPSHOT)] * 2


def test_an_encrypted_text_that_is_not_a_snapshot_is_refused(client):
    """Regression guard: the server's own encryption around something else."""
    account = sign_in()
    for results in (None, [], "synthetic", 5):
        response = client.put(LATEST, json={"snapshot": security.create_results_snapshot(results)}, headers=account)
        assert (response.status_code, response.json()) == (400, BAD_SNAPSHOT)


@pytest.mark.parametrize("choice", ["xlsx", "pdf"])
def test_a_snapshot_made_while_free_exports_everything_with_the_package(client, choice):
    full, account = _full_quiz(client, sign_in()), sign_in("free")
    body = _full_quiz(client, account)
    ids = [program["program_id"] for program in body["comparison"]["programs"][:3]]
    request = {"format": choice, "snapshot": body["snapshot"], **({"program_ids": ids} if choice == "pdf" else {})}
    assert client.post(EXPORT, json=request, headers=account).status_code == 403
    set_tier(account, "decision_clarity")
    data = _ok(client.post(EXPORT, json=request, headers=account))
    assert "access" not in data
    assert data["programs"][:3] == full["comparison"]["programs"][:3]
    assert len(data["programs"]) == (3 if choice == "pdf" else 12)

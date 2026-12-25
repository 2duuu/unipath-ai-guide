"""The basic and the full answer, and snapshots, by docs/decisions/0027-free-and-full-comparison.md.

`basic_of` works out what a free student may get from the complete answer to the same quiz, so the
tests compare whole answers: anything more in one is a failure. The rule of 0018 is written out
here from the document, not taken from the app.
"""
import importlib.util
import time
from copy import deepcopy
from datetime import datetime, timedelta

from app.core import security
from app.db.database import SessionLocal, StudentProfileDB

OPEN_PART = "field"
MISSING = ("unknown", "not_asked")
FULL_TIERS = ["decision_clarity", "application_prep", "guided_support"]
# None: the column is empty. The last two are not packages: one never was, one is written wrongly.
FREE_TIERS = ["free", None, "", "synthetic_unknown", "DECISION_CLARITY"]


def sign_in(tier="decision_clarity", username=None):
    """The headers of a new account with this package."""
    with SessionLocal() as db:
        number = db.query(StudentProfileDB).count()
        username = username or f"synthetic_student_{number}"
        account = StudentProfileDB(username=username, email=f"{username}@example.com", package_tier=tier)
        db.add(account)
        db.commit()
        # The model's default would replace an empty package.
        db.query(StudentProfileDB).filter_by(id=account.id).update({"package_tier": tier})
        db.commit()
        return {"Authorization": f"Bearer {security.create_access_token({'user_id': account.id})}"}


def set_tier(headers, tier):
    account = security.decode_token(headers["Authorization"].removeprefix("Bearer "))["user_id"]
    with SessionLocal() as db:
        db.query(StudentProfileDB).filter_by(id=account).update({"package_tier": tier})
        db.commit()


# --- Answers ---


def fit_of(components):
    """0018: at least 70% matches, most points first; at most 40% does not, most missing points first; three of each.
    Equal ones stay in the order of the parts."""
    scored = [part for part in components if part["status"] == "scored"]
    matches = [part for part in scored if part["points"] >= 0.7 * part["max_points"] - 1e-9]
    mismatches = [part for part in scored if part["points"] <= 0.4 * part["max_points"] + 1e-9]
    return {
        "matches": [part["id"] for part in sorted(matches, key=lambda part: -part["points"])[:3]],
        "mismatches": [
            part["id"] for part in sorted(mismatches, key=lambda part: part["points"] - part["max_points"])[:3]],
    }


def _basic_part(part):
    if part["id"] == OPEN_PART and part["status"] not in MISSING:
        return part
    if part["status"] in MISSING:
        return {**part, "max_points": part["max_points"] if part["id"] == OPEN_PART else None}
    return {**part, "points": None, "max_points": None, "locked": True}


def _basic_program(program, is_criteria):
    basic = {**program, "components": [_basic_part(part) for part in program["components"]]}
    return {**basic, "fit": fit_of(program["components"])} if is_criteria else basic


def basic_comparison(comparison):
    is_criteria = comparison["schema_version"] == "2"
    return {**comparison, "access": "basic",
            "programs": [_basic_program(program, is_criteria) for program in comparison["programs"]]}


def basic_of(full):
    """What the same quiz answers without the package, but for the snapshot and the profile's token."""
    basic = without_secrets(full)
    if basic.get("comparison"):
        basic["comparison"] = basic_comparison(basic["comparison"])
    if "scoring_version" in basic:  # version 2
        basic["access"] = "basic"
        for results in ("matches", "unranked"):
            basic[results] = [_basic_program(result, True) for result in basic[results]]
    return basic


def without_secrets(body):
    return {key: deepcopy(value) for key, value in body.items()
            if key not in ("snapshot", "profile_id", "profile_token")}


def dictionaries(value):
    """Every dictionary in a response, at any depth."""
    if isinstance(value, dict):
        yield value
    for item in value.values() if isinstance(value, dict) else value if isinstance(value, list) else ():
        yield from dictionaries(item)


def assert_no_points_but_the_open_ones(body):
    """Also under a key that the contract does not know."""
    for found in dictionaries(body):
        points = {key: value for key, value in found.items() if "point" in key.lower() and value is not None}
        assert not points or found.get("id") == OPEN_PART, found


def without_access(comparison):
    """The comparison as the snapshot holds it."""
    return {key: value for key, value in comparison.items() if key != "access"}


# --- Snapshots ---


def results_in(snapshot):
    """What the server reads in a snapshot. Nobody else can."""
    assert snapshot, "the response has no snapshot"
    results = security.verify_results_snapshot(snapshot)
    assert results is not None, "the server does not accept its own snapshot"
    return results


snapshot_of = security.create_results_snapshot


def changed(snapshot):
    """One character in the middle is another one."""
    middle = len(snapshot) // 2
    return snapshot[:middle] + ("A" if snapshot[middle] != "A" else "B") + snapshot[middle + 1:]


def server_with_key(key, monkeypatch):
    """The security code as another server process loads it, with this secret."""
    monkeypatch.setenv("JWT_SECRET_KEY", key)
    spec = importlib.util.spec_from_file_location("synthetic_other_server", security.__file__)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def move_clock(monkeypatch, by):
    """Snapshots are made and read at another time. Signing in keeps the real time."""
    real = time.time

    class Moved(datetime):
        @classmethod
        def utcnow(cls):
            return datetime.utcnow() + by

        @classmethod
        def now(cls, tz=None):
            return datetime.now(tz) + by

    monkeypatch.setattr(time, "time", lambda: real() + by.total_seconds())
    monkeypatch.setattr(security, "datetime", Moved)


def expired_snapshot(results, monkeypatch, age=timedelta(hours=24, minutes=1)):
    with monkeypatch.context() as patch:
        move_clock(patch, -age)
        return snapshot_of(results)

"""Accounts of every package, complete answers, and snapshots, by docs/decisions/0040-two-packages.md.

Everyone gets the same complete answer to a quiz. The rule of 0018, which the explanations of version 2 use, is written
out here from the document, not taken from the app.
"""
import importlib.util
import time
from copy import deepcopy
from datetime import datetime, timedelta

from app.core import security
from app.db.database import SessionLocal, StudentProfileDB

PAID_TIERS = ["application_prep", "guided_support"]
# All of these count as free. None: the column is empty. The last one is a package that is gone; the two before it never were one.
FREE_TIERS = ["free", None, "", "synthetic_unknown", "DECISION_CLARITY", "decision_clarity"]


def sign_in(tier="free", username=None):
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


def without_secrets(body):
    return {key: deepcopy(value) for key, value in body.items()
            if key not in ("snapshot", "profile_id", "profile_token")}


def dictionaries(value):
    """Every dictionary in a response, at any depth."""
    if isinstance(value, dict):
        yield value
    for item in value.values() if isinstance(value, dict) else value if isinstance(value, list) else ():
        yield from dictionaries(item)


def assert_complete(body):
    """The points of every scored part and the maximum of every part, and nothing about a lock."""
    parts = [found for found in dictionaries(body) if "max_points" in found]
    for part in parts:
        assert part["max_points"] is not None, part
        # Version 1 also has "neutral" and "not_scored", with points. Only missing data has none.
        assert (part["points"] is None) == (part["status"] in ("unknown", "not_asked")), part
    assert parts or not body.get("matches"), "no result has its points"
    assert {key for found in dictionaries(body) for key in found} & {"access", "locked", "fit"} == set()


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

"""Password attempts are limited per account and per address (docs/decisions/0009-login-limits-and-errors.md).

Time is controlled without a hook in the app: `clock` replaces time.time() and the
datetime class in the app's modules. The app must read the time in Python, not in SQL.
"""
import hashlib
import json
import os
import secrets
import sqlite3
import subprocess
import sys
import time
import datetime as datetime_module
from datetime import datetime, timezone
from pathlib import Path

import pytest
from passlib.context import CryptContext

from app.core import security
from app.db.database import SessionLocal, StudentProfileDB
from tests.core.synthetic_backend import ObservedApp, temporary_database

WINDOW = 15 * 60
ACCOUNT_LIMIT, ADDRESS_LIMIT = 5, 50
USERNAME, EMAIL, PASSWORD = "synthetic_owner", "owner@example.com", "synthetic-password-1"
OTHER = "synthetic_other"
ACCOUNT_ID = 987654321
WRONG = "synthetic-wrong-guess"
ADDRESS, OTHER_ADDRESS = "203.0.113.77", "198.51.100.23"
TOO_MANY = {"detail": "Too many sign-in attempts. Please try again later."}


class Clock:
    def __init__(self):
        self.now = float(int(time.time()))

    def advance(self, seconds):
        self.now += seconds


@pytest.fixture
def clock(monkeypatch):
    clock = Clock()
    real_datetime, real_time = datetime, time.time

    class AnyDatetime(type):
        def __instancecheck__(cls, instance):
            return isinstance(instance, real_datetime)

    class FakeDatetime(real_datetime, metaclass=AnyDatetime):
        @classmethod
        def now(cls, tz=None):
            return cls.fromtimestamp(clock.now, tz)

        @classmethod
        def utcnow(cls):
            return cls.fromtimestamp(clock.now, timezone.utc).replace(tzinfo=None)

    replacements = {real_datetime: FakeDatetime, real_time: lambda: clock.now}
    for name, module in list(sys.modules.items()):
        if name == "app" or name.startswith("app."):
            for attribute in ("datetime", "time"):
                value = module.__dict__.get(attribute)
                if value in (real_datetime, real_time):
                    monkeypatch.setattr(module, attribute, replacements[value])
    monkeypatch.setattr(datetime_module, "datetime", FakeDatetime)
    monkeypatch.setattr(time, "time", replacements[real_time])
    monkeypatch.setattr(time, "time_ns", lambda: int(clock.now * 1e9))
    return clock


class Site:
    def __init__(self, database):
        self.database = database
        self.app = ObservedApp(database)
        with SessionLocal() as db:
            db.add_all([
                StudentProfileDB(id=ACCOUNT_ID, username=USERNAME, email=EMAIL, name="Synthetic",
                                 is_verified=False, password_hash=security.hash_password(PASSWORD)),
                StudentProfileDB(username=OTHER, email="other@example.com", name="Synthetic",
                                 is_verified=False, password_hash=security.hash_password(PASSWORD)),
            ])
            db.commit()

    def login(self, username, password=WRONG, address=ADDRESS, headers=None):
        return self.app.client(address).post(
            # json.dumps escapes what UTF-8 cannot encode; the client's own `json=` would fail.
            "/api/auth/login", content=json.dumps({"username": username, "password": password}),
            headers={"Content-Type": "application/json", **(headers or {})},
        )

    def fail(self, username=USERNAME, times=1, address=ADDRESS):
        for _ in range(times):
            assert self.login(username, address=address).status_code == 401

    def fail_from_address(self, times=ADDRESS_LIMIT, address=ADDRESS):
        """Failures spread over unknown names, so no account limit is reached."""
        for number in range(times):
            self.fail(f"synthetic_ghost_{number}", address=address)


@pytest.fixture
def site(tmp_path, monkeypatch, clock):
    # The usual hash is slow on purpose; its cost does not matter here.
    cheap = CryptContext(schemes=["argon2"], argon2__time_cost=1, argon2__memory_cost=8, argon2__parallelism=1)
    monkeypatch.setattr(security, "pwd_context", cheap)
    with temporary_database(tmp_path / "limits.db") as database:
        yield Site(database)


def _assert_limited(response, wait=None):
    assert response.status_code == 429, f"expected 429, got {response.status_code}"
    assert response.json() == TOO_MANY
    seconds = response.headers["Retry-After"]
    assert seconds.isdecimal() and int(seconds) >= 1, f"Retry-After: {seconds!r}"
    if wait is not None:
        # The contract does not say whether an attempt exactly 15 minutes old still counts.
        assert wait <= int(seconds) <= wait + 1
    return int(seconds)


# --- One account ---


@pytest.mark.parametrize("username", [USERNAME, EMAIL, "synthetic_ghost"], ids=["username", "email", "unknown"])
def test_sixth_attempt_is_limited(site, username):
    site.fail(username, times=ACCOUNT_LIMIT)
    _assert_limited(site.login(username), wait=WINDOW)


@pytest.mark.parametrize("last", [USERNAME, EMAIL])
def test_username_and_email_count_together(site, last):
    site.fail(USERNAME, times=3)
    site.fail(EMAIL, times=2)
    _assert_limited(site.login(last))


def test_an_account_is_limited_across_addresses(site):
    for number in range(ACCOUNT_LIMIT):
        site.fail(address=f"203.0.113.{number}")
    _assert_limited(site.login(USERNAME, address=OTHER_ADDRESS))


def test_correct_password_is_refused_while_limited(site):
    site.fail(times=ACCOUNT_LIMIT)
    before = site.database.rows()["student_profiles"]
    _assert_limited(site.login(USERNAME, PASSWORD))
    assert site.database.rows()["student_profiles"] == before, "the sign-in was recorded"


def test_other_accounts_and_signed_in_people_are_not_affected(site):
    token = site.login(USERNAME, PASSWORD).json()["access_token"]
    site.fail(times=ACCOUNT_LIMIT)
    _assert_limited(site.login(USERNAME))
    assert site.login(OTHER, PASSWORD).status_code == 200
    me = site.app.client().get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200


def test_unknown_names_ignore_case_and_surrounding_whitespace(site):
    for name in ("synthetic_ghost", "SYNTHETIC_GHOST", "  synthetic_ghost", "Synthetic_Ghost\t", " synthetic_GHOST "):
        site.fail(name)
    _assert_limited(site.login("synthetic_ghost"))


@pytest.mark.parametrize("known, unknown", [
    (USERNAME, "synthetic_ghost"), (EMAIL, "ghost@example.com"),
], ids=["username", "email"])
def test_responses_do_not_show_whether_an_account_exists(site, known, unknown):
    """Includes other spellings: an unknown name is limited for all of them."""
    def responses(name):
        attempts = [name] * ACCOUNT_LIMIT + [name, name.upper(), f" {name} "]
        return [(r.status_code, r.json(), dict(r.headers)) for r in map(site.login, attempts)]

    of_unknown = responses(unknown)
    assert [status for status, *_ in of_unknown] == [401] * 5 + [429] * 3
    assert responses(known) == of_unknown


def test_success_clears_the_accounts_failures(site):
    site.fail(USERNAME, times=2)
    site.fail(EMAIL, times=2)
    assert site.login(EMAIL, PASSWORD).status_code == 200
    site.fail(USERNAME, times=ACCOUNT_LIMIT)
    _assert_limited(site.login(USERNAME))


SURROGATE = "\ud800"  # valid in JSON, but cannot be encoded as UTF-8
TOO_LONG = "a" * 5000  # more than the password hash accepts


@pytest.mark.parametrize("password", [SURROGATE, f"{PASSWORD}{SURROGATE}", TOO_LONG],
                         ids=["surrogate", "password-and-surrogate", "too-long"])
@pytest.mark.parametrize("known", [USERNAME, EMAIL], ids=["username", "email"])
def test_unusable_password_is_a_counted_failure_that_shows_nothing(site, known, password):
    def responses(name):
        return [(r.status_code, r.text, dict(r.headers))
                for r in (site.login(name, password) for _ in range(ACCOUNT_LIMIT + 1))]

    of_unknown = responses("ghost@example.com" if known == EMAIL else "synthetic_ghost")
    assert [status for status, *_ in of_unknown] == [401] * 5 + [429]
    assert responses(known) == of_unknown
    _assert_limited(site.login(known, PASSWORD))
    assert site.app.escaped == []


def test_unusable_passwords_count_for_the_address(site):
    for number in range(ADDRESS_LIMIT):
        site.login(USERNAME if number < ACCOUNT_LIMIT else f"synthetic_ghost_{number}", SURROGATE)
    _assert_limited(site.login(OTHER, PASSWORD))


@pytest.mark.parametrize("name", [SURROGATE, USERNAME + SURROGATE], ids=["surrogate", "known-name-and-surrogate"])
def test_unusable_name_is_an_unknown_name(site, name):
    attempts = [site.login(name) for _ in range(ACCOUNT_LIMIT + 1)]
    expected = [site.login("synthetic_ghost") for _ in range(ACCOUNT_LIMIT + 1)]
    assert [(r.status_code, r.text) for r in attempts] == [(r.status_code, r.text) for r in expected]
    _assert_limited(attempts[-1], wait=WINDOW)
    assert site.login(USERNAME, PASSWORD).status_code == 200, "another account was limited"


def test_unusable_names_count_for_the_address(site):
    for number in range(ADDRESS_LIMIT):
        site.login(f"synthetic_ghost_{number}{SURROGATE}")
    _assert_limited(site.login(USERNAME, PASSWORD))


# --- Time ---


def test_limit_ends_when_retry_after_says(site, clock):
    site.fail(times=ACCOUNT_LIMIT)
    clock.advance(100)
    seconds = _assert_limited(site.login(USERNAME), wait=WINDOW - 100)
    clock.advance(seconds - 2)
    _assert_limited(site.login(USERNAME))
    clock.advance(2)
    assert site.login(USERNAME, PASSWORD).status_code == 200


def test_attempts_expire_one_by_one(site, clock):
    for _ in range(ACCOUNT_LIMIT):
        site.fail()
        clock.advance(60)
    clock.advance(_assert_limited(site.login(USERNAME), wait=WINDOW - 300))
    site.fail()  # the oldest failure expired, so exactly one attempt is allowed
    _assert_limited(site.login(USERNAME), wait=59)


def test_retry_after_is_rounded_up_to_whole_seconds(site, clock):
    site.fail(times=ACCOUNT_LIMIT)
    clock.advance(WINDOW - 0.4)
    _assert_limited(site.login(USERNAME), wait=1)


def test_limited_attempts_are_not_counted_and_do_not_extend_the_wait(site, clock):
    site.fail(times=ACCOUNT_LIMIT)
    clock.advance(WINDOW - 60)
    for _ in range(ADDRESS_LIMIT + 1):
        _assert_limited(site.login(USERNAME), wait=60)
    assert site.login(OTHER, PASSWORD).status_code == 200, "limited attempts counted for the address"
    clock.advance(61)
    site.fail(times=ACCOUNT_LIMIT)


# --- One address ---


def test_fifty_first_attempt_from_an_address_is_limited(site):
    site.fail_from_address()
    _assert_limited(site.login(USERNAME, PASSWORD), wait=WINDOW)
    _assert_limited(site.login("synthetic_new_ghost"), wait=WINDOW)
    assert site.login(USERNAME, PASSWORD, address=OTHER_ADDRESS).status_code == 200


def test_success_does_not_clear_the_addresss_failures(site):
    site.fail_from_address(ADDRESS_LIMIT - 1)
    assert site.login(USERNAME, PASSWORD).status_code == 200
    site.fail(USERNAME)
    _assert_limited(site.login(USERNAME, PASSWORD))


def test_address_limit_ends_after_the_window(site, clock):
    site.fail_from_address()
    clock.advance(_assert_limited(site.login(USERNAME, PASSWORD)))
    assert site.login(USERNAME, PASSWORD).status_code == 200


def test_forwarding_headers_do_not_change_the_address(site):
    def headers(address):
        return {"X-Forwarded-For": address, "X-Real-IP": address, "Forwarded": f"for={address}"}

    for number in range(ADDRESS_LIMIT):
        response = site.login(f"synthetic_ghost_{number}", headers=headers(f"192.0.2.{number}"))
        assert response.status_code == 401
    _assert_limited(site.login(USERNAME, PASSWORD, headers=headers("192.0.2.200")))
    # Claiming the limited address does not lock anyone else out either.
    response = site.login(USERNAME, PASSWORD, address=OTHER_ADDRESS, headers=headers(ADDRESS))
    assert response.status_code == 200


def test_retry_after_covers_both_limits(site, clock):
    site.fail_from_address(ADDRESS_LIMIT - ACCOUNT_LIMIT)
    clock.advance(300)
    site.fail(times=ACCOUNT_LIMIT)
    # The address is free again after 600 seconds, the account only after 900.
    clock.advance(_assert_limited(site.login(USERNAME), wait=WINDOW))
    assert site.login(USERNAME, PASSWORD).status_code == 200


# --- What is stored ---


def _new_rows(before, after):
    return {table: [row for row in rows if row not in before.get(table, [])]
            for table, rows in after.items() if rows != before.get(table, [])}


def test_nothing_readable_is_stored(site):
    ghost = "Synthetic_Ghost@Example.com"
    before = site.database.rows()
    site.fail(ghost)
    site.fail(USERNAME)
    site.fail(EMAIL)
    stored = _new_rows(before, site.database.rows())
    assert stored, "no failure was stored in the database"
    text = json.dumps(stored, default=repr).lower()

    readable = [ghost, USERNAME, EMAIL, WRONG, ADDRESS, str(ACCOUNT_ID)]
    for value in readable:
        assert value.lower() not in text, f"{value} is stored"
    # A hash without a key can be reversed by trying likely names and addresses.
    for value in {variant for value in readable for variant in (value, value.lower())}:
        for algorithm in ("md5", "sha1", "sha256", "sha512", "blake2b", "blake2s"):
            digest = hashlib.new(algorithm, value.encode()).hexdigest()
            assert digest not in text, f"{value} is stored as {algorithm} without a key"


def test_old_records_are_deleted_at_the_next_attempt(site, clock):
    before = {table: len(rows) for table, rows in site.database.rows().items()}

    def records():
        return sum(len(rows) - before.get(table, 0) for table, rows in site.database.rows().items())

    site.fail(times=3)
    site.fail("synthetic_ghost", times=2)
    assert records() > 0, "no failure was stored in the database"
    clock.advance(WINDOW + 1)
    assert site.login(OTHER, PASSWORD, address=OTHER_ADDRESS).status_code == 200
    assert records() == 0


# --- Every response ---


def test_every_outcome_releases_its_connections(site):
    assert site.login(USERNAME, PASSWORD).status_code == 200
    site.fail(times=ACCOUNT_LIMIT)
    _assert_limited(site.login(USERNAME))
    assert set(site.app.held) == {0}


def test_browsers_can_read_retry_after(site):
    site.fail(times=ACCOUNT_LIMIT)
    response = site.login(USERNAME, headers={"Origin": "http://localhost:3000"})
    _assert_limited(response)
    assert response.headers["Access-Control-Allow-Origin"] == "http://localhost:3000"
    exposed = response.headers.get("Access-Control-Expose-Headers", "")
    assert "retry-after" in [name.strip().lower() for name in exposed.split(",")]


@pytest.mark.parametrize("password, status", [(PASSWORD, 200), (WRONG, 401)], ids=["correct", "wrong"])
@pytest.mark.parametrize("earlier_failures", [0, 1])
def test_database_is_not_locked_while_the_password_is_checked(
    site, monkeypatch, password, status, earlier_failures
):
    """The check is slow on purpose; other workers must be able to write meanwhile."""
    site.fail(times=earlier_failures)
    verify = security.pwd_context.verify
    writes = []

    def verify_while_another_worker_writes(*args, **kwargs):
        other = sqlite3.connect(site.database.path, timeout=0, isolation_level=None)
        try:
            other.execute("BEGIN IMMEDIATE")  # takes the write lock, or fails at once
            other.execute("ROLLBACK")
            writes.append("possible")
        except sqlite3.OperationalError as error:
            writes.append(str(error))
        finally:
            other.close()
        return verify(*args, **kwargs)

    monkeypatch.setattr(security.pwd_context, "verify", verify_while_another_worker_writes)
    assert site.login(USERNAME, password).status_code == status
    assert writes == ["possible"]


# --- Several processes ---

WORKER = """
import json, sys
from fastapi.testclient import TestClient
from app.main import app

with TestClient(app) as client:
    for line in sys.stdin:
        path, body = json.loads(line)
        print("STATUS", client.post(path, json=body).status_code, flush=True)
"""


class Worker:
    """The real app in its own process."""

    def __init__(self, database, key):
        env = {k: v for k, v in os.environ.items() if k not in ("APP_ENV",)}
        env.update(DATABASE_URL=f"sqlite:///{database}", JWT_SECRET_KEY=key)
        self.process = subprocess.Popen(
            [sys.executable, "-W", "ignore", "-c", WORKER], cwd=Path(__file__).resolve().parents[2],
            env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True,
        )

    def post(self, path, **body):
        self.process.stdin.write(json.dumps([path, body]) + "\n")
        self.process.stdin.flush()
        for line in self.process.stdout:
            if line.startswith("STATUS"):
                return int(line.split()[1])
        raise AssertionError("the worker stopped")

    def login(self, password=WRONG):
        return self.post("/api/auth/login", username=USERNAME, password=password)

    def close(self):
        self.process.stdin.close()
        self.process.stdout.close()
        self.process.wait(timeout=10)


@pytest.fixture
def start_worker(tmp_path):
    workers = []

    def start(key):
        workers.append(Worker(tmp_path / "workers.db", key))
        return workers[-1]

    yield start
    for worker in workers:
        worker.close()


def _register(worker):
    assert worker.post("/api/auth/register", username=USERNAME, email=EMAIL, password=PASSWORD) == 200


def test_workers_share_the_limits_and_a_restart_keeps_them(start_worker):
    key = secrets.token_urlsafe(48)
    first = start_worker(key)
    _register(first)
    second = start_worker(key)
    assert [first.login(), second.login(), first.login(), second.login(), first.login()] == [401] * 5
    assert [first.login(), second.login(PASSWORD)] == [429, 429]
    assert start_worker(key).login(PASSWORD) == 429


def test_limits_reset_with_a_new_key(start_worker):
    """What happens at each restart with a random development key (0008)."""
    first = start_worker(secrets.token_urlsafe(48))
    _register(first)
    assert [first.login() for _ in range(6)] == [401] * 5 + [429]
    assert start_worker(secrets.token_urlsafe(48)).login(PASSWORD) == 200

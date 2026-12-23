"""The token signing key is never public (docs/decisions/0008-private-signing-key.md).

The key is chosen once, when the backend starts, so each scenario starts the real app in
its own process with its own environment and temporary database. All keys are generated
for the test. The JWT_SECRET_KEY and APP_ENV of the machine running it are never used.
"""
import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from itertools import count
from pathlib import Path

import pytest

BACKEND = Path(__file__).resolve().parents[2]
PLACEHOLDER = "your-secret-key-change-in-production"
OLD_EXAMPLE = "your-secret-key-here-change-in-production"  # from a deleted setup guide
EMAIL = "student@example.com"
STRONG = secrets.token_urlsafe(48)
EXACTLY_32 = secrets.token_hex(16)
ONLY_31 = secrets.token_hex(16)[:31]
QUOTED = f'"{secrets.token_urlsafe(48)}"'
MIXED = f"Aa'\"{secrets.token_urlsafe(48)}"

# Starts the app, registers a synthetic user (always ID 1), then reports which of the
# given tokens it accepts. Results go to a file: stdout and stderr are the app's own.
PROBE = """
import json, logging, sys

records = []

class Collect(logging.Handler):
    def emit(self, record):
        records.append([record.levelname, record.getMessage()])

logging.getLogger().addHandler(Collect())
logging.getLogger().addHandler(logging.StreamHandler())

from fastapi import HTTPException
from fastapi.testclient import TestClient
from app.core import security
from app.main import app

def decodes(token):
    try:
        security.decode_token(token)
        return True
    except HTTPException as error:
        assert error.status_code == 401
        return False

with TestClient(app) as client:
    registered = client.post("/api/auth/register", json={
        "username": "synthetic", "email": "student@example.com", "password": "synthetic-pass-1",
    }).json()
    assert registered["user"]["id"] == 1
    me = lambda token: client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code
    tokens = json.load(sys.stdin)
    result = {
        "key": security.SECRET_KEY,
        "access": registered["access_token"],
        "own_access_status": me(registered["access_token"]),
        "access_status": {name: me(token) for name, token in tokens.items()},
        "decodes": {name: decodes(token) for name, token in tokens.items()},
        "reset_email": {name: security.verify_password_reset_token(token) for name, token in tokens.items()},
        "records": records,
    }
with open(sys.argv[1], "w") as file:
    json.dump(result, file)
"""


def _sign(claims, key):
    """An HS256 token built by hand: PyJWT refuses empty keys, but an attacker would not."""
    def encode(data):
        return base64.urlsafe_b64encode(data).rstrip(b"=")

    parts = [encode(json.dumps(part).encode()) for part in ({"alg": "HS256", "typ": "JWT"}, claims)]
    signature = hmac.new(key.encode(), b".".join(parts), hashlib.sha256).digest()
    return b".".join([*parts, encode(signature)]).decode()


def _tokens(key):
    """One token of each type, signed with the given key, for the synthetic user."""
    claims = {"user_id": 1, "email": EMAIL, "exp": int(time.time()) + 600}
    return {kind: _sign({**claims, "type": kind}, key) for kind in ("access", "refresh", "reset")}


FORGED = {
    f"{name}-{kind}": token
    for name, key in {"placeholder": PLACEHOLDER, "old-example": OLD_EXAMPLE, "empty": "", "blank": "   "}.items()
    for kind, token in _tokens(key).items()
}


class Run:
    """One start of the backend. `result` is None if it refused to start."""

    def __init__(self, process, result_file):
        self.returncode = process.returncode
        self.output = process.stdout + process.stderr
        self.result = json.loads(result_file.read_text()) if result_file.exists() else None

    @property
    def key_records(self):
        return [record for record in self.result["records"] if "JWT_SECRET_KEY" in record[1]]


@pytest.fixture(scope="module")
def start(tmp_path_factory):
    folder = tmp_path_factory.mktemp("signing-key")
    numbers = count()

    def start(key=None, app_env=None, tokens=FORGED):
        name = next(numbers)
        env = {k: v for k, v in os.environ.items()
               if k not in ("JWT_SECRET_KEY", "APP_ENV") and not k.startswith("LLM_")}
        env["DATABASE_URL"] = f"sqlite:///{folder / f'{name}.db'}"
        if key is not None:
            env["JWT_SECRET_KEY"] = key
        if app_env is not None:
            env["APP_ENV"] = app_env
        result_file = folder / f"{name}.json"
        process = subprocess.run(
            [sys.executable, "-W", "ignore", "-c", PROBE, str(result_file)],
            cwd=BACKEND, env=env, input=json.dumps(tokens),
            capture_output=True, text=True, timeout=60,
        )
        return Run(process, result_file)

    return start


REFUSED = {
    "placeholder": (PLACEHOLDER, None),
    "placeholder-development": (PLACEHOLDER, "development"),
    "placeholder-production": (PLACEHOLDER, "production"),
    "placeholder-with-whitespace": (f"  {PLACEHOLDER}\n", None),
    "placeholder-uppercase": (PLACEHOLDER.upper(), None),
    "placeholder-double-quoted": (f'"{PLACEHOLDER}"', None),
    "placeholder-single-quoted": (f"'{PLACEHOLDER}'", "production"),
    "old-example": (OLD_EXAMPLE, None),
    "old-example-title-case-quoted-with-whitespace": (f" '{OLD_EXAMPLE.title()}' ", "production"),
    "too-short": (ONLY_31, None),
    "too-short-development": (ONLY_31, "development"),
    "too-short-production": (ONLY_31, "production"),
    "too-short-after-trimming": (f"   {ONLY_31}   ", None),
    "production-unset": (None, "production"),
    "production-empty": ("", "production"),
    "production-blank": (" \t ", "production"),
    "production-uppercase": (None, "PRODUCTION"),
    "production-mixed-case-with-whitespace": (None, " Production\t"),
}
ACCEPTED = {
    "strong": (STRONG, None),
    "strong-development": (STRONG, "development"),
    "strong-production": (STRONG, "production"),
    "strong-with-whitespace": (f" \t{STRONG}\n", "production"),
    "exactly-32-characters": (EXACTLY_32, "production"),
    "strong-in-quotes": (QUOTED, "production"),
    "strong-with-capitals-and-quotes": (f" {MIXED} ", "production"),
}
RANDOM = {
    "unset": (None, None),
    "empty": ("", None),
    "blank": ("   ", None),
    "unset-development": (None, "development"),
    "unset-empty-app-env": (None, ""),
}


@pytest.fixture(scope="module")
def runs(start):
    """Every scenario, started in parallel to keep the tests fast."""
    scenarios = {**REFUSED, **ACCEPTED, **RANDOM}
    with ThreadPoolExecutor(max_workers=6) as pool:
        return dict(zip(scenarios, pool.map(lambda args: start(*args), scenarios.values())))


def _assert_started(run):
    assert run.result is not None, f"the backend did not start:\n{run.output[-1500:]}"
    assert run.returncode == 0


def _assert_refused(run, value):
    assert run.result is None and run.returncode != 0, "the backend started"
    assert "JWT_SECRET_KEY" in run.output, run.output[-1500:]
    assert "secrets.token_urlsafe" in run.output, "the message does not say how to create a key"
    if value and value.strip():
        assert value.strip()[:12] not in run.output, "the rejected value was printed"


# --- Refusing to start ---


@pytest.mark.parametrize("scenario", REFUSED)
def test_backend_refuses_to_start(runs, scenario):
    _assert_refused(runs[scenario], REFUSED[scenario][0])


@pytest.mark.parametrize("change", [str, lambda value: f'"{value.upper()}"'], ids=["as-is", "uppercase-quoted"])
def test_backend_refuses_the_value_from_the_example_file(start, change):
    """The example line may be commented out."""
    example = (BACKEND / ".env.example").read_text(encoding="utf-8")
    values = re.findall(r"^[ \t#]*JWT_SECRET_KEY=(.*)$", example, flags=re.MULTILINE)
    assert len(values) == 1 and values[0].strip(), "backend/.env.example has no example JWT_SECRET_KEY"
    value = change(values[0].strip().strip("\"'"))
    _assert_refused(start(value), value)


# --- A private key ---


@pytest.mark.parametrize("scenario", ACCEPTED)
def test_private_key_is_used_without_surrounding_whitespace(runs, scenario):
    run = runs[scenario]
    _assert_started(run)
    assert run.result["key"] == ACCEPTED[scenario][0].strip()
    assert run.result["own_access_status"] == 200
    assert run.key_records == [], "a private key needs no warning"


def test_processes_with_the_same_key_accept_each_others_tokens(runs, start):
    first = runs["strong"]
    _assert_started(first)
    second = start(f"{STRONG} ", "production", {"other": first.result["access"]})
    _assert_started(second)
    assert second.result["access_status"] == {"other": 200}


# --- No key outside production ---


@pytest.mark.parametrize("scenario", RANDOM)
def test_missing_key_is_replaced_by_a_random_one_with_one_warning(runs, scenario):
    run = runs[scenario]
    _assert_started(run)
    assert len(run.result["key"]) >= 32
    assert run.result["own_access_status"] == 200
    assert [level for level, _ in run.key_records] == ["WARNING"]
    assert "secrets.token_urlsafe" in run.key_records[0][1]


def test_every_process_gets_its_own_random_key(runs):
    for scenario in RANDOM:
        _assert_started(runs[scenario])
    assert len({runs[scenario].result["key"] for scenario in RANDOM}) == len(RANDOM)


def test_tokens_from_another_process_with_a_random_key_are_rejected(runs, start):
    first = runs["unset"]
    _assert_started(first)
    second = start(tokens={"other": first.result["access"]})
    _assert_started(second)
    assert second.result["access_status"] == {"other": 401}


# --- Forged tokens and output, however the backend started ---


def test_hand_signed_tokens_are_accepted_with_the_right_key(start):
    """Control: the forged tokens below are rejected because of their key alone."""
    run = start(STRONG, tokens=_tokens(STRONG))
    _assert_started(run)
    assert run.result["access_status"] == {"access": 200, "refresh": 401, "reset": 401}
    assert run.result["decodes"] == {"access": True, "refresh": True, "reset": True}
    assert run.result["reset_email"] == {"access": None, "refresh": None, "reset": EMAIL}


@pytest.mark.parametrize("scenario", [*ACCEPTED, *RANDOM])
def test_tokens_signed_with_a_public_or_empty_key_are_rejected(runs, scenario):
    run = runs[scenario]
    _assert_started(run)
    assert set(run.result["access_status"].values()) == {401}, run.result["access_status"]
    assert not any(run.result["decodes"].values()), run.result["decodes"]
    assert not any(run.result["reset_email"].values()), run.result["reset_email"]


@pytest.mark.parametrize("scenario", [*ACCEPTED, *RANDOM])
def test_the_key_is_never_printed_or_logged(runs, scenario):
    run = runs[scenario]
    _assert_started(run)
    key = run.result["key"]
    assert key.strip(), "the key is empty"
    logged = "\n".join(message for _, message in run.result["records"])
    assert key[:12] not in run.output + logged

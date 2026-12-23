"""Tokens the app signs must expire, and signed-in endpoints reject tokens that cannot.

Contract (BUG-TOKEN-EXP-1):
1. A correctly signed access token with no "exp" claim gets the same 401 as any invalid
   token: detail "Could not validate credentials" and "WWW-Authenticate: Bearer".
2. An access token whose "user_id" is not exactly an int (string, bool, float, null,
   missing) gets the same 401, even when it names a real user.
3. A password reset token with no "exp" claim does not verify.
4. Tokens the app creates keep working, and expired tokens stay rejected.

All rows live in a per-test in-memory database, and the TestClient is not used as a
context manager, so the app's startup init_db() never runs against a database file.
"""
from datetime import datetime, timedelta

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

from app.core import security
from app.db.database import Base, SessionLocal, engine
from app.main import app

PROTECTED_GET_ENDPOINTS = ["/api/auth/me", "/api/quiz/results", "/api/user/package-info"]
EXPLAIN_ENDPOINT = "/api/llm/explain-results"
USERNAME = "synthetic_expiry_student"
EMAIL = "expiry.student@example.com"
PASSWORD = "synthetic-password-1"
MISSING = object()


@pytest.fixture
def client():
    memory_engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(bind=memory_engine)
    SessionLocal.configure(bind=memory_engine)
    try:
        yield TestClient(app)
    finally:
        SessionLocal.configure(bind=engine)
        memory_engine.dispose()


@pytest.fixture
def user_id(client):
    """Register a synthetic user and return its (real, existing) id."""
    response = client.post(
        "/api/auth/register",
        json={"username": USERNAME, "email": EMAIL, "password": PASSWORD},
    )
    assert response.status_code == 200, response.text
    return response.json()["user"]["id"]


def _sign(claims):
    return jwt.encode(claims, security.SECRET_KEY, algorithm=security.ALGORITHM)


def _access_claims(user_id, with_exp=True):
    claims = {"type": "access"}
    if user_id is not MISSING:
        claims["user_id"] = user_id
    if with_exp:
        claims["exp"] = datetime.utcnow() + timedelta(minutes=5)
    return claims


def _get(client, path, token):
    return client.get(path, headers={"Authorization": f"Bearer {token}"})


def _explain(client, token):
    return client.post(
        EXPLAIN_ENDPOINT,
        json={"quiz_result_id": 1},
        headers={"Authorization": f"Bearer {token}"},
    )


def _assert_rejected(response):
    assert response.status_code == 401, (
        f"expected 401, got {response.status_code}: {response.text}"
    )
    assert response.json() == {"detail": "Could not validate credentials"}
    assert response.headers["WWW-Authenticate"] == "Bearer"


# --- Criterion 1: access tokens without an expiry are rejected ---


@pytest.mark.parametrize("path", PROTECTED_GET_ENDPOINTS)
def test_access_token_without_exp_is_rejected(client, user_id, path):
    token = _sign(_access_claims(user_id, with_exp=False))
    _assert_rejected(_get(client, path, token))


def test_access_token_without_exp_is_rejected_by_explain_results(client, user_id):
    token = _sign(_access_claims(user_id, with_exp=False))
    _assert_rejected(_explain(client, token))


def test_decode_token_rejects_a_token_without_exp():
    from fastapi import HTTPException

    token = _sign({"type": "access", "user_id": 1})
    with pytest.raises(HTTPException) as info:
        security.decode_token(token)
    assert info.value.status_code == 401
    assert info.value.detail == "Could not validate credentials"
    assert info.value.headers == {"WWW-Authenticate": "Bearer"}


# --- Criterion 2: user_id must be exactly an int ---


@pytest.mark.parametrize(
    "make_user_id",
    [
        lambda uid: str(uid),
        lambda uid: True,
        lambda uid: float(uid),
        lambda uid: None,
        lambda uid: MISSING,
    ],
    ids=["string", "bool", "float", "null", "missing"],
)
def test_access_token_with_non_int_user_id_is_rejected(client, user_id, make_user_id):
    # The bool case names id 1, so it only matches a real user if the user's id is 1.
    assert user_id == 1, "fixture assumption: the first registered user has id 1"
    token = _sign(_access_claims(make_user_id(user_id)))
    _assert_rejected(_get(client, "/api/auth/me", token))


@pytest.mark.parametrize("path", PROTECTED_GET_ENDPOINTS)
def test_access_token_with_string_user_id_is_rejected_everywhere(client, user_id, path):
    token = _sign(_access_claims(str(user_id)))
    _assert_rejected(_get(client, path, token))


# --- Criterion 3: reset tokens without an expiry do not verify ---


def test_reset_token_without_exp_does_not_verify():
    token = _sign({"type": "reset", "email": EMAIL})
    assert security.verify_password_reset_token(token) is None


# --- Criterion 4: regression guards ---


def test_guard_hand_signed_access_token_with_exp_is_accepted(client, user_id):
    """Control: the rejections above are caused by the missing exp / user_id type alone."""
    response = _get(client, "/api/auth/me", _sign(_access_claims(user_id)))
    assert response.status_code == 200
    assert response.json()["id"] == user_id


@pytest.mark.parametrize("path", PROTECTED_GET_ENDPOINTS)
def test_guard_default_access_token_is_accepted(client, user_id, path):
    token = security.create_access_token({"user_id": user_id})
    assert _get(client, path, token).status_code == 200


def test_guard_access_token_with_custom_lifetime_is_accepted(client, user_id):
    token = security.create_access_token({"user_id": user_id}, expires_delta=timedelta(minutes=2))
    response = _get(client, "/api/auth/me", token)
    assert response.status_code == 200
    assert response.json()["id"] == user_id


def test_guard_expired_access_token_is_rejected(client, user_id):
    token = security.create_access_token({"user_id": user_id}, expires_delta=timedelta(minutes=-5))
    _assert_rejected(_get(client, "/api/auth/me", token))


def test_guard_generated_reset_token_verifies():
    token = security.generate_password_reset_token(EMAIL)
    assert security.verify_password_reset_token(token) == EMAIL


def test_guard_expired_reset_token_does_not_verify():
    token = _sign({"type": "reset", "email": EMAIL, "exp": datetime.utcnow() - timedelta(minutes=5)})
    assert security.verify_password_reset_token(token) is None


def test_guard_quiz_profile_token_round_trips():
    assert security.verify_quiz_profile_token(security.create_quiz_profile_token(42)) == 42


def test_guard_quiz_profile_token_without_exp_does_not_verify():
    assert security.verify_quiz_profile_token(_sign({"type": "quiz_profile", "profile_id": 42})) is None

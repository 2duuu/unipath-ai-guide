"""Only access tokens may authenticate requests to protected endpoints.

Contract: a token whose "type" claim is missing or is not exactly "access" gets the
same 401 response as an invalid token, so the reason is not revealed.

All rows live in a per-test in-memory database, and the TestClient is not used as a
context manager, so the app's startup init_db() never runs against a database file.
"""
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy import create_engine
from sqlalchemy.pool import StaticPool

from app.core import security
from app.db.database import Base, SessionLocal, engine
from app.main import app

PROTECTED_ENDPOINTS = ["/api/auth/me", "/api/quiz/results", "/api/user/package-info"]
USERNAME = "synthetic_student"
PASSWORD = "synthetic-password-1"
NO_TYPE = object()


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
def registered(client):
    """Register a synthetic user and return the register response body."""
    response = client.post(
        "/api/auth/register",
        json={"username": USERNAME, "email": "student@example.com", "password": PASSWORD},
    )
    assert response.status_code == 200, response.text
    return response.json()


def _login(client):
    response = client.post(
        "/api/auth/login", json={"username": USERNAME, "password": PASSWORD}
    )
    assert response.status_code == 200, response.text
    return response.json()


def _signed_token(user_id, token_type, key=None):
    """An unexpired token that differs from a real access token only as requested."""
    claims = {"user_id": user_id, "exp": datetime.utcnow() + timedelta(minutes=5)}
    if token_type is not NO_TYPE:
        claims["type"] = token_type
    return jwt.encode(claims, key or security.SECRET_KEY, algorithm=security.ALGORITHM)


def _get(client, path, token):
    return client.get(path, headers={"Authorization": f"Bearer {token}"})


def _assert_rejected(response):
    assert response.status_code == 401, (
        f"expected 401, got {response.status_code}"
    )
    assert response.json() == {"detail": "Could not validate credentials"}
    assert response.headers["WWW-Authenticate"] == "Bearer"


# --- The bug: other token types are accepted as access tokens ---


@pytest.mark.parametrize("path", PROTECTED_ENDPOINTS)
def test_refresh_token_from_register_is_rejected(client, registered, path):
    _assert_rejected(_get(client, path, registered["refresh_token"]))


def test_refresh_token_from_login_is_rejected(client, registered):
    _assert_rejected(_get(client, "/api/auth/me", _login(client)["refresh_token"]))


@pytest.mark.parametrize(
    "token_type",
    ["reset", "unknown", "ACCESS", "", None, NO_TYPE],
    ids=["reset", "unknown", "wrong-case", "empty", "null", "missing"],
)
def test_token_without_exact_access_type_is_rejected(client, registered, token_type):
    token = _signed_token(registered["user"]["id"], token_type)
    _assert_rejected(_get(client, "/api/auth/me", token))


# --- Regression guards: behavior that must not change ---


@pytest.mark.parametrize("path", PROTECTED_ENDPOINTS)
def test_access_token_from_register_is_accepted(client, registered, path):
    assert _get(client, path, registered["access_token"]).status_code == 200


def test_access_token_from_login_identifies_the_user(client, registered):
    response = _get(client, "/api/auth/me", _login(client)["access_token"])
    assert response.status_code == 200
    assert response.json()["id"] == registered["user"]["id"]
    assert response.json()["username"] == USERNAME


def test_hand_signed_access_token_is_accepted(client, registered):
    """Control: _signed_token's rejections above are caused by the type claim alone."""
    token = _signed_token(registered["user"]["id"], "access")
    assert _get(client, "/api/auth/me", token).status_code == 200


def test_expired_access_token_is_rejected(client, registered):
    token = security.create_access_token(
        {"user_id": registered["user"]["id"]}, expires_delta=timedelta(minutes=-5)
    )
    _assert_rejected(_get(client, "/api/auth/me", token))


def test_malformed_token_is_rejected(client):
    _assert_rejected(_get(client, "/api/auth/me", "not-a-jwt"))


def test_wrongly_signed_access_token_is_rejected(client, registered):
    token = _signed_token(registered["user"]["id"], "access", key="a-different-key")
    _assert_rejected(_get(client, "/api/auth/me", token))


def test_access_token_without_user_id_is_rejected(client):
    _assert_rejected(_get(client, "/api/auth/me", security.create_access_token({})))


def test_password_reset_verification_accepts_only_reset_tokens():
    email = "student@example.com"
    claims = {"user_id": 1, "email": email}
    reset_token = security.generate_password_reset_token(email)
    assert security.verify_password_reset_token(reset_token) == email
    assert security.verify_password_reset_token(security.create_access_token(claims)) is None
    assert security.verify_password_reset_token(security.create_refresh_token(claims)) is None

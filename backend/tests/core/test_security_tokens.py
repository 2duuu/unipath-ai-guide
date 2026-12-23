"""
Characterization tests for JWT handling in app/core/security.py.

They pin the current behaviour so the JWT library can be replaced
(python-jose -> PyJWT, a security upgrade) without changing what tokens are
accepted or rejected. Passwords are synthetic.
"""
import asyncio
import base64
import json
from datetime import timedelta

import pytest
from fastapi import HTTPException

from app.core import security


def b64(data: dict) -> str:
    return base64.urlsafe_b64encode(json.dumps(data).encode()).rstrip(b"=").decode()


def assert_unauthorized(token: str):
    with pytest.raises(HTTPException) as info:
        security.decode_token(token)
    assert info.value.status_code == 401
    assert info.value.detail == "Could not validate credentials"
    assert info.value.headers == {"WWW-Authenticate": "Bearer"}


def test_access_token_round_trip():
    token = security.create_access_token({"user_id": 7, "email": "student@example.com"})
    payload = security.decode_token(token)
    assert payload["user_id"] == 7
    assert payload["email"] == "student@example.com"
    assert payload["type"] == "access"
    assert isinstance(payload["exp"], int)


def test_access_token_honours_a_custom_lifetime():
    short = security.decode_token(security.create_access_token({"user_id": 1}, timedelta(minutes=1)))
    default = security.decode_token(security.create_access_token({"user_id": 1}))
    assert default["exp"] - short["exp"] >= (security.ACCESS_TOKEN_EXPIRE_MINUTES - 1) * 60 - 5


def test_refresh_token_has_refresh_type():
    payload = security.decode_token(security.create_refresh_token({"user_id": 7}))
    assert payload["type"] == "refresh"
    assert payload["user_id"] == 7


def test_create_does_not_mutate_the_input():
    data = {"user_id": 7}
    security.create_access_token(data)
    security.create_refresh_token(data)
    assert data == {"user_id": 7}


def test_tokens_use_hs256():
    header = json.loads(base64.urlsafe_b64decode(security.create_access_token({"user_id": 1}).split(".")[0] + "=="))
    assert header["alg"] == "HS256"


def test_expired_token_is_rejected():
    assert_unauthorized(security.create_access_token({"user_id": 7}, timedelta(seconds=-10)))


def test_tampered_token_is_rejected():
    header, _, signature = security.create_access_token({"user_id": 7}).split(".")
    forged = b64({"user_id": 1, "type": "access", "exp": 4102444800})
    assert_unauthorized(f"{header}.{forged}.{signature}")


def test_unsigned_alg_none_token_is_rejected():
    token = f"{b64({'alg': 'none', 'typ': 'JWT'})}.{b64({'user_id': 1, 'exp': 4102444800})}."
    assert_unauthorized(token)


def test_token_signed_with_another_secret_is_rejected(monkeypatch):
    monkeypatch.setattr(security, "SECRET_KEY", "a-different-test-secret-of-sufficient-length")
    token = security.create_access_token({"user_id": 7})
    monkeypatch.undo()
    assert_unauthorized(token)


def test_garbage_token_is_rejected():
    assert_unauthorized("not-a-jwt")


def test_current_user_id_from_access_token():
    token = security.create_access_token({"user_id": 42})
    assert asyncio.run(security.get_current_user_id(token)) == 42


def test_current_user_id_requires_user_id_claim():
    token = security.create_access_token({"email": "student@example.com"})
    with pytest.raises(HTTPException) as info:
        asyncio.run(security.get_current_user_id(token))
    assert info.value.status_code == 401


def test_password_reset_token_round_trip():
    token = security.generate_password_reset_token("student@example.com")
    assert security.verify_password_reset_token(token) == "student@example.com"


def test_password_reset_rejects_other_token_types_and_garbage():
    assert security.verify_password_reset_token(security.create_access_token({"email": "student@example.com"})) is None
    assert security.verify_password_reset_token("not-a-jwt") is None


def test_password_hashing_round_trip():
    hashed = security.hash_password("synthetic-password-123")
    assert hashed != "synthetic-password-123"
    assert security.verify_password("synthetic-password-123", hashed)
    assert not security.verify_password("wrong-password", hashed)

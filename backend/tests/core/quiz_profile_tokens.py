"""Signs quiz profile tokens for tests, following docs/decisions/0007-quiz-profile-tokens.md.

The tokens are built from the contract, not with the app's own helper, so the tests also
check that the app and the contract agree.
"""
from datetime import datetime, timedelta

from jose import jwt

from app.core import security

HEADER = "X-Quiz-Profile-Token"


def signed_token(claims, key=None, expires_in=timedelta(hours=24)):
    return jwt.encode(
        {**claims, "exp": datetime.utcnow() + expires_in},
        key or security.SECRET_KEY,
        algorithm=security.ALGORITHM,
    )


def profile_headers(profile_id):
    """The header a student with this quiz profile sends."""
    return {HEADER: signed_token({"type": "quiz_profile", "profile_id": profile_id})}

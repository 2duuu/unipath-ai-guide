"""
Authentication utilities for UniHub.
Handles password hashing, JWT token generation and validation.
"""
import base64
import hashlib
import hmac
import json
import logging
import os
import secrets
from datetime import datetime, timedelta
from typing import Any, Optional, Tuple
import jwt
from cryptography.fernet import Fernet, InvalidToken
from jwt import InvalidTokenError
from passlib.context import CryptContext
from passlib.exc import PasswordSizeError
from fastapi import HTTPException, status, Depends
from fastapi.security import OAuth2PasswordBearer
from sqlalchemy.orm import Session

logger = logging.getLogger(__name__)

MIN_SECRET_KEY_LENGTH = 32
# Example values that have been public in this repository, so they can never be keys.
PUBLIC_SECRET_KEYS = {
    "your-secret-key-change-in-production",
    "your-secret-key-here-change-in-production",
    "replace-me-with-a-long-random-private-value",
}
CREATE_KEY_HINT = 'Create one with: python -c "import secrets; print(secrets.token_urlsafe(48))"'


def _load_secret_key() -> str:
    """The token signing key, following docs/decisions/0008-private-signing-key.md."""
    key = os.getenv("JWT_SECRET_KEY", "").strip()
    if key:
        # Some environment-file tools leave quotes in the value.
        is_public = key.strip("\"'").strip().lower() in PUBLIC_SECRET_KEYS
        # Never put the rejected value in the message.
        if is_public or len(key) < MIN_SECRET_KEY_LENGTH:
            raise RuntimeError(
                "JWT_SECRET_KEY must be a private random value of at least "
                f"{MIN_SECRET_KEY_LENGTH} characters. {CREATE_KEY_HINT}"
            )
        return key
    if os.getenv("APP_ENV", "").strip().lower() == "production":
        raise RuntimeError(f"JWT_SECRET_KEY must be set in production. {CREATE_KEY_HINT}")
    logger.warning(
        "JWT_SECRET_KEY is not set, so a temporary key is used and sign-ins end when the "
        "backend restarts. %s", CREATE_KEY_HINT,
    )
    return secrets.token_urlsafe(48)


# Configuration
SECRET_KEY = _load_secret_key()
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_MINUTES = 30
REFRESH_TOKEN_EXPIRE_DAYS = 7
QUIZ_PROFILE_TOKEN_EXPIRE_HOURS = 24
RESULTS_SNAPSHOT_EXPIRE_HOURS = 24

# Password hashing context - using argon2 for Python 3.14 compatibility
pwd_context = CryptContext(schemes=["argon2"], deprecated="auto")

# OAuth2 scheme for token extraction
oauth2_scheme = OAuth2PasswordBearer(tokenUrl="/api/auth/login")


def hash_password(password: str) -> str:
    """Hash a password using argon2."""
    return pwd_context.hash(password)


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a password against its hash."""
    try:
        return pwd_context.verify(plain_password, hashed_password)
    except (UnicodeEncodeError, PasswordSizeError):
        # Too long or not valid Unicode, so it cannot be anyone's password.
        return False


def create_access_token(data: dict, expires_delta: Optional[timedelta] = None) -> str:
    """
    Create a JWT access token.
    
    Args:
        data: Dictionary of claims to encode in the token
        expires_delta: Optional expiration time delta
        
    Returns:
        Encoded JWT token string
    """
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    
    to_encode.update({"exp": expire, "type": "access"})
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt


def create_refresh_token(data: dict) -> str:
    """
    Create a JWT refresh token with longer expiration.
    
    Args:
        data: Dictionary of claims to encode in the token
        
    Returns:
        Encoded JWT refresh token string
    """
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(days=REFRESH_TOKEN_EXPIRE_DAYS)
    to_encode.update({"exp": expire, "type": "refresh"})
    encoded_jwt = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return encoded_jwt


def decode_token(token: str) -> dict:
    """
    Decode and validate a JWT token.
    
    Args:
        token: JWT token string
        
    Returns:
        Dictionary of decoded claims
        
    Raises:
        HTTPException: If token is invalid or expired
    """
    try:
        # Every token the app signs has an expiry, so one without "exp" is not ours to trust.
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM], options={"require": ["exp"]})
        return payload
    except InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )


async def get_current_user_id(token: str = Depends(oauth2_scheme)) -> int:
    """
    Dependency to extract and validate the current user from a JWT token.
    
    Args:
        token: JWT token from Authorization header
        
    Returns:
        User ID from token
        
    Raises:
        HTTPException: If token is invalid, is not an access token, or user_id is missing
    """
    payload = decode_token(token)
    user_id = payload.get("user_id")
    
    # Refresh and reset tokens are signed with the same key, so check the type too.
    # create_access_token signs an int; bool is a subclass of int, so compare the exact type.
    if payload.get("type") != "access" or type(user_id) is not int:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    
    return user_id


def create_quiz_profile_token(profile_id: int, quiz_version: int = 1) -> str:
    """Sign a token that gives access to one quiz profile (docs/decisions/0007, 0016)."""
    expire = datetime.utcnow() + timedelta(hours=QUIZ_PROFILE_TOKEN_EXPIRE_HOURS)
    claims = {"type": "quiz_profile", "profile_id": profile_id, "quiz_version": quiz_version, "exp": expire}
    return jwt.encode(claims, SECRET_KEY, algorithm=ALGORITHM)


def read_quiz_profile_token(token: str) -> Optional[Tuple[int, Any]]:
    """The quiz profile ID and quiz version in a valid quiz profile token, None otherwise.

    The caller decides whether the version is available. Older tokens have none: version 1.
    """
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM], options={"require": ["exp"]})
    except InvalidTokenError:
        return None
    profile_id = payload.get("profile_id")
    # bool is a subclass of int, so compare the exact type.
    if payload.get("type") != "quiz_profile" or type(profile_id) is not int:
        return None
    return profile_id, payload.get("quiz_version", 1)


def verify_quiz_profile_token(token: str) -> Optional[int]:
    """The quiz profile ID in a valid quiz profile token, None otherwise."""
    claims = read_quiz_profile_token(token)
    return claims[0] if claims else None


def _snapshot_cipher() -> Fernet:
    """Its key comes from the server's secret, for this use only."""
    key = hmac.new(SECRET_KEY.encode(), b"unihub:results-snapshot", hashlib.sha256).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def create_results_snapshot(results: dict) -> str:
    """Encrypt full quiz results, so that an export can prove what the student saw (docs/decisions/0013) and
    the browser cannot read what the package does not include (0027). Never put answers or IDs of people in it.
    """
    return _snapshot_cipher().encrypt(json.dumps(results, separators=(",", ":")).encode()).decode()


def verify_results_snapshot(token: str) -> Optional[dict]:
    """The results in a valid snapshot, None otherwise."""
    try:
        content = _snapshot_cipher().decrypt(token.encode(), ttl=RESULTS_SNAPSHOT_EXPIRE_HOURS * 3600)
    except (InvalidToken, UnicodeEncodeError):
        return None
    results = json.loads(content)
    return results if isinstance(results, dict) else None


def generate_password_reset_token(email: str) -> str:
    """
    Generate a password reset token.
    
    Args:
        email: User email address
        
    Returns:
        Reset token string
    """
    expire = datetime.utcnow() + timedelta(hours=1)  # Reset tokens expire in 1 hour
    to_encode = {"email": email, "exp": expire, "type": "reset"}
    token = jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)
    return token


def verify_password_reset_token(token: str) -> Optional[str]:
    """
    Verify a password reset token and extract the email.
    
    Args:
        token: Reset token string
        
    Returns:
        Email address if valid, None otherwise
    """
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM], options={"require": ["exp"]})
        if payload.get("type") != "reset":
            return None
        email: str = payload.get("email")
        return email
    except InvalidTokenError:
        return None

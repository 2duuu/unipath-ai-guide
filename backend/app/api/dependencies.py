"""Request dependencies that decide which account a request belongs to.

The owner always comes from the access token, never from the request body
(docs/decisions/0006-quiz-ownership.md).
"""
from typing import Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import OAuth2PasswordBearer

from app.core.security import get_current_user_id
from app.db.database import SessionLocal, StudentProfileDB

_optional_token = OAuth2PasswordBearer(tokenUrl="/api/auth/login", auto_error=False)


def get_account_id(user_id: int = Depends(get_current_user_id)) -> int:
    """The signed-in account's ID. 401 if the token is invalid or the account is gone."""
    db = SessionLocal()
    try:
        # Anonymous quiz profiles share this table and can reuse a deleted account's ID;
        # only accounts have a username.
        account = db.query(StudentProfileDB.id).filter(
            StudentProfileDB.id == user_id,
            StudentProfileDB.username.isnot(None),
        ).first()
    finally:
        db.close()
    if account is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Could not validate credentials",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user_id


async def get_optional_account_id(token: Optional[str] = Depends(_optional_token)) -> Optional[int]:
    """The signed-in account's ID, or None without a Bearer token. A bad token is still a 401."""
    if token is None:
        return None
    return get_account_id(await get_current_user_id(token))

"""Request dependencies that decide which account or quiz profile a request belongs to.

The owner always comes from a signed token, never from the request body
(docs/decisions/0006-quiz-ownership.md, docs/decisions/0007-quiz-profile-tokens.md).
"""
from typing import Optional, Tuple, Union

from fastapi import Depends, Header, HTTPException, Response, status
from fastapi.security import OAuth2PasswordBearer

from app.core.packages import PackageFeature, PackageTier, has_feature_access
from app.core.security import get_current_user_id, read_quiz_profile_token
from app.db.database import SessionLocal, StudentProfileDB
from app.quiz.versions import QUIZZES, CriteriaQuiz, QuizVersion, is_available

# The URLs are the same for every student, so a shared cache could mix up their responses.
NO_STORE = {"Cache-Control": "no-store"}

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


def package_of(account_id: int) -> PackageTier:
    """The account's package now; an unrecognised one counts as free."""
    db = SessionLocal()
    try:
        tier = db.query(StudentProfileDB.package_tier).filter(StudentProfileDB.id == account_id).scalar()
    finally:
        db.close()
    try:
        return PackageTier(tier or PackageTier.FREE)
    except ValueError:
        return PackageTier.FREE


async def get_optional_account_id(token: Optional[str] = Depends(_optional_token)) -> Optional[int]:
    """The signed-in account's ID, or None without a Bearer token. A bad token is still a 401."""
    if token is None:
        return None
    return get_account_id(await get_current_user_id(token))


async def get_account_id_if_valid(token: Optional[str] = Depends(_optional_token)) -> Optional[int]:
    """The same, but a bad token counts as signed out, so that no finished quiz is lost."""
    try:
        return await get_optional_account_id(token)
    except HTTPException:
        return None


def has_full_comparison(account_id: Optional[int]) -> bool:
    """Whether the student gets the points of every part (docs/decisions/0027-free-and-full-comparison.md)."""
    return account_id is not None and has_feature_access(package_of(account_id), PackageFeature.TRADEOFF_ANALYSIS)


def _get_quiz_session(
    response: Response, x_quiz_profile_token: Optional[str] = Header(None)
) -> Tuple[int, int]:
    """The quiz profile's ID and quiz version. 403 without a valid token, 404 if the profile is gone."""
    session = read_quiz_profile_token(x_quiz_profile_token) if x_quiz_profile_token else None
    if session is None or not is_available(session[1]):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This quiz session is invalid or has expired",
            headers=NO_STORE,
        )
    profile_id = session[0]
    db = SessionLocal()
    try:
        # An account can reuse a deleted profile's ID; quiz profiles have no username.
        profile = db.query(StudentProfileDB.id).filter(
            StudentProfileDB.id == profile_id,
            StudentProfileDB.username.is_(None),
        ).first()
    finally:
        db.close()
    if profile is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, detail="Profile not found", headers=NO_STORE
        )
    response.headers.update(NO_STORE)
    return session


def get_quiz_profile_id(session: Tuple[int, int] = Depends(_get_quiz_session)) -> int:
    """The quiz profile the token gives access to."""
    return session[0]


def get_quiz(session: Tuple[int, int] = Depends(_get_quiz_session)) -> Union[QuizVersion, CriteriaQuiz]:
    """The quiz version the student started with (docs/decisions/0016-quiz-versions.md)."""
    return QUIZZES[session[1]]

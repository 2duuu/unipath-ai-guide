"""Limits on failed sign-ins (docs/decisions/0009-login-limits-and-errors.md).

A failure is counted for the submitted name, for the account it belongs to (so username and
email count together) and for the client address. Functions work in the caller's transaction.
"""
import hashlib
import hmac
import math
import time
from typing import Dict, Optional

from sqlalchemy.orm import Session

from app.core import security
from app.db.database import LoginFailureDB, StudentProfileDB

WINDOW_SECONDS = 15 * 60
ACCOUNT_LIMIT = 5
ADDRESS_LIMIT = 50


def _key(kind: str, value: str) -> str:
    """A keyed hash: without the signing key it cannot be matched to likely names."""
    message = f"login-failure:{kind}:{value}".encode()
    return hmac.new(security.SECRET_KEY.encode(), message, hashlib.sha256).hexdigest()


def _name_key(name: str) -> str:
    return _key("name", name.strip().lower())


def limit_keys(name: str, account: Optional[StudentProfileDB], address: Optional[str]) -> Dict[str, int]:
    """The keys an attempt counts for, each with its limit."""
    keys = {_name_key(name): ACCOUNT_LIMIT}
    if account is not None:
        keys[_key("account", str(account.id))] = ACCOUNT_LIMIT
    if address:
        keys[_key("address", address)] = ADDRESS_LIMIT
    return keys


def seconds_until_allowed(db: Session, keys: Dict[str, int]) -> int:
    """How long until an attempt is allowed; 0 if it is allowed now. Deletes old failures."""
    now = time.time()
    db.query(LoginFailureDB).filter(LoginFailureDB.failed_at <= now - WINDOW_SECONDS).delete()
    wait = 0
    for key, limit in keys.items():
        # The attempt is allowed once the limit-th most recent failure is too old to count.
        blocking = db.query(LoginFailureDB.failed_at).filter(
            LoginFailureDB.key == key
        ).order_by(LoginFailureDB.failed_at.desc()).offset(limit - 1).first()
        if blocking:
            wait = max(wait, math.ceil(blocking.failed_at + WINDOW_SECONDS - now), 1)
    return wait


def record_failure(db: Session, keys: Dict[str, int]) -> None:
    now = time.time()
    db.add_all(LoginFailureDB(key=key, failed_at=now) for key in keys)


def clear_account_failures(db: Session, account: StudentProfileDB) -> None:
    """After a successful sign-in. Failures counted for the address stay."""
    keys = [_key("account", str(account.id)), _name_key(account.username), _name_key(account.email)]
    db.query(LoginFailureDB).filter(LoginFailureDB.key.in_(keys)).delete()

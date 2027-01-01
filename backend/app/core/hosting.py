"""Settings that depend on where the backend runs (docs/decisions/0038-hosting-on-free-plans.md).

Errors name the setting and never its value: a database address holds a password.
"""
import os
import re
from ipaddress import ip_address
from typing import List, Optional

from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import ArgumentError
from starlette.requests import Request

LOCAL_ORIGINS = [f"http://localhost:{port}" for port in (3000, 5173, 8080, 8081, 8082, 8083, 8084)]  # React/Vite defaults
ORIGIN = re.compile(r"https?://[a-z0-9][a-z0-9.-]*(:(?P<port>\d{1,5}))?")
POSTGRES_DRIVER = "postgresql+psycopg"


def _setting(name: str) -> str:
    return os.getenv(name, "").strip()


def is_production() -> bool:
    return _setting("APP_ENV").lower() == "production"


def read_database_url(name: str) -> Optional[URL]:
    """The database address in this setting, or None if it is blank."""
    value = _setting(name)
    if not value:
        return None
    try:
        url = make_url(value)
        if url.drivername in ("postgres", "postgresql"):
            url = url.set(drivername=POSTGRES_DRIVER)
        url.get_dialect()
    except (ArgumentError, ValueError):
        raise RuntimeError(f"{name} is not a database address that can be used") from None
    return url


def working_database_url(local: str) -> URL:
    """DATABASE_URL, or the local file outside production."""
    url = read_database_url("DATABASE_URL")
    if url is None and is_production():
        raise RuntimeError("DATABASE_URL must be set in production, because the host can erase a local file at any time")
    return url or make_url(local)


def allowed_origins() -> List[str]:
    """The websites that may call the API."""
    value = _setting("ALLOWED_ORIGINS")
    if not value:
        return [] if is_production() else LOCAL_ORIGINS
    origins = [origin.strip().removesuffix("/").lower() for origin in value.split(",")]
    for origin in origins:
        match = ORIGIN.fullmatch(origin)
        if not match or int(match["port"] or 0) > 65535:
            raise RuntimeError("ALLOWED_ORIGINS must be website addresses such as https://example.com, separated by commas")
    return origins


ADDRESS_HEADER = _setting("CLIENT_ADDRESS_HEADER")


def client_address(request: Request) -> Optional[str]:
    """The visitor's address: from the host's own header if one is set, otherwise of the connection."""
    if ADDRESS_HEADER:
        values = request.headers.getlist(ADDRESS_HEADER)
        try:
            [value] = values
            return str(ip_address(value.strip()))
        except ValueError:  # missing, there twice, or not one address
            pass
    return request.client.host if request.client else None

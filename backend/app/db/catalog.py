"""Copies the university catalog file into the working database at startup.

See docs/decisions/0010-separate-student-data.md.
"""
import hashlib
import os
import sqlite3
from pathlib import Path
from typing import Optional

from sqlalchemy import create_engine, delete, insert, select, update
from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.db.database import (
    BASE_DIR,
    AdmissionCriteriaDB,
    CatalogStateDB,
    CourseDB,
    ProgramDB,
    ProgramDetailDB,
    UniversityDB,
)

CATALOG_PATH = BASE_DIR / "data" / "catalog.db"

# Referenced tables come first
CATALOG_TABLES = [
    model.__table__ for model in (UniversityDB, ProgramDB, CourseDB, AdmissionCriteriaDB, ProgramDetailDB)
]
STATE = CatalogStateDB.__table__
STATE_ID = 1


def catalog_path() -> Path:
    """The website's catalog, or for tests the one that CATALOG_FILE names. RuntimeError in production.

    See docs/decisions/0037-real-programs-in-the-catalog.md."""
    named = os.getenv("CATALOG_FILE", "").strip()
    if not named:
        return CATALOG_PATH
    if os.getenv("APP_ENV", "").strip().lower() == "production":
        raise RuntimeError("CATALOG_FILE must be empty in production, because it is for tests only")
    return Path(named).resolve()


def sync_catalog(engine: Engine, path: Optional[Path] = None) -> None:
    """Replace the catalog tables with the file's content if the file has changed."""
    path = path or catalog_path()
    try:
        file_hash = hashlib.sha256(path.read_bytes()).hexdigest()
        previous = _stored_hash(engine)
        if previous != file_hash:
            _replace_catalog(engine, _read_catalog(path), previous, file_hash)
    except (OSError, SQLAlchemyError, ValueError) as error:
        raise RuntimeError(f"The university catalog in {path} could not be loaded: {error}") from error


def _stored_hash(engine: Engine) -> Optional[str]:
    with engine.connect() as connection:
        return connection.scalar(select(STATE.c.sha256).where(STATE.c.id == STATE_ID))


def _read_catalog(path: Path) -> dict:
    # Read-only, so a missing file is an error and is not created
    catalog = create_engine(
        "sqlite://", creator=lambda: sqlite3.connect(f"{path.as_uri()}?mode=ro", uri=True)
    )
    try:
        with catalog.connect() as connection:
            return {
                table: [dict(row) for row in connection.execute(select(table)).mappings()]
                for table in CATALOG_TABLES
            }
    finally:
        catalog.dispose()


def _replace_catalog(engine: Engine, rows: dict, previous: Optional[str], file_hash: str) -> None:
    try:
        with engine.connect() as connection, connection.begin() as transaction:
            # Changing the hash first makes other starting workers wait here. Only the one
            # that still finds the previous hash copies; the others have nothing to do.
            if previous is None:
                connection.execute(insert(STATE).values(id=STATE_ID, sha256=file_hash))
            else:
                claimed = connection.execute(
                    update(STATE)
                    .where(STATE.c.id == STATE_ID, STATE.c.sha256 == previous)
                    .values(sha256=file_hash)
                )
                if claimed.rowcount == 0:
                    transaction.rollback()
                    return
            for table in reversed(CATALOG_TABLES):
                connection.execute(delete(table))
            for table in CATALOG_TABLES:
                if rows[table]:
                    connection.execute(insert(table), rows[table])
    except IntegrityError:
        # Another worker may have stored the first hash. Otherwise the catalog is invalid.
        if _stored_hash(engine) != file_hash:
            raise

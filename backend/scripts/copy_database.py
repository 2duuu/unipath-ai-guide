"""Copy every table from one database to an empty one: a backup, or putting one back.

Run from backend/: COPY_FROM=... COPY_TO=... python -m scripts.copy_database
Contract: docs/decisions/0038-hosting-on-free-plans.md, "Backup". A copy holds students' data: keep it private.
"""
import os
import sys

from sqlalchemy import Integer, create_engine, func, insert, select, text
from sqlalchemy.engine import URL, Connection
from sqlalchemy.pool import NullPool

from app.core.hosting import read_database_url
from app.db.database import Base

BATCH = 500


def _address(name: str) -> URL:
    url = read_database_url(name)
    if url is None:
        raise RuntimeError(f"{name} must be set to a database address")
    return url


def _check_source(url: URL) -> None:
    # SQLite would make a missing file
    if url.get_backend_name() == "sqlite" and not os.path.isfile(url.database or ""):
        raise RuntimeError("COPY_FROM names a file that does not exist")


def _continue_ids(target: Connection, table) -> None:
    """PostgreSQL counts new IDs by itself, so tell it which ones are used."""
    for column in table.primary_key:
        if isinstance(column.type, Integer):
            sequence = target.scalar(select(func.pg_get_serial_sequence(table.name, column.name)))
            highest = target.scalar(select(func.max(column)))
            if sequence and highest:
                target.execute(text("SELECT setval(:sequence, :highest)"), {"sequence": sequence, "highest": highest})


def copy_database(source_url: URL, target_url: URL) -> dict:
    """All rows or none. Returns the number of rows by table."""
    tables = Base.metadata.sorted_tables  # an account before what belongs to it
    source_engine = create_engine(source_url, poolclass=NullPool)
    if source_engine.dialect.name == "postgresql":
        # Everything as it was at one moment, also while students use the site
        source_engine = source_engine.execution_options(isolation_level="REPEATABLE READ")
    target_engine = create_engine(target_url, poolclass=NullPool)
    counts = {}
    with source_engine.connect() as source, target_engine.begin() as target:
        Base.metadata.create_all(bind=target)
        if any(target.execute(select(table).limit(1)).first() for table in tables):
            raise RuntimeError("COPY_TO already has data. Use an empty database")
        for table in tables:
            counts[table.name] = 0
            for rows in source.execution_options(yield_per=BATCH).execute(select(table)).mappings().partitions():
                target.execute(insert(table), [dict(row) for row in rows])
                counts[table.name] += len(rows)
            if target.dialect.name == "postgresql":
                _continue_ids(target, table)
    return counts


def main() -> None:
    os.umask(0o077)  # a file that this makes is for its owner only
    try:
        source, target = _address("COPY_FROM"), _address("COPY_TO")
        _check_source(source)
        counts = copy_database(source, target)
    except RuntimeError as error:
        sys.exit(f"{error}. Nothing was copied.")
    except Exception as error:  # its text can hold an address or a student's data
        sys.exit(f"The copy failed ({type(error).__name__}). Nothing was copied.")
    for table, count in counts.items():
        print(f"{table}: {count}")


if __name__ == "__main__":
    main()

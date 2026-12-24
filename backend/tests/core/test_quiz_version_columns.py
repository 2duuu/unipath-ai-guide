"""Databases from before the quiz versions gain the new columns when the backend starts.

Contract: docs/decisions/0016-quiz-versions.md, rule 6. Every start is the real app in its own
process, on a synthetic database that holds student data.
"""
import sqlite3
import threading
import time
from contextlib import closing, contextmanager, nullcontext

import pytest

from tests.core.catalog_backend import OLD_CATALOG, BackendCopy, write_catalog
from tests.core.test_catalog_startup import WORKERS, create_old_database

COLUMN = "quiz_version"
TABLES = ("quiz_results", "saved_quiz_attempts")
HISTORY = """
from app.core.security import create_access_token
headers = {"Authorization": "Bearer " + create_access_token({"user_id": 1})}
result = {
    "quiz_results": client.get("/api/quiz/results", headers=headers).json()["quiz_results"],
    "saved_quiz_attempts": client.get("/api/quiz/attempts", headers=headers).json()["quiz_attempts"],
}
"""


def _columns(path):
    """The column names of every table."""
    with closing(sqlite3.connect(path)) as connection:
        tables = [name for (name,) in connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")]
        return {table: [column[1] for column in connection.execute(f'PRAGMA table_info("{table}")')] for table in tables}


def _rows(path, columns):
    """Every row of the given tables and columns, as stored."""
    with closing(sqlite3.connect(path)) as connection:
        return {
            table: connection.execute(f'SELECT {", ".join(names)} FROM "{table}" ORDER BY rowid').fetchall()
            for table, names in columns.items()
        }


def _drop_column(path, tables=TABLES):
    with closing(sqlite3.connect(path)) as connection:
        for table in tables:
            if COLUMN in _columns(path)[table]:
                connection.execute(f"ALTER TABLE {table} DROP COLUMN {COLUMN}")
        connection.commit()


@pytest.fixture
def backend(tmp_path):
    """A started backend from before the quiz versions: its catalog is up to date, and it has
    three results and three attempts. Its rows and columns are in `before` and `columns`."""
    copy = BackendCopy(tmp_path)
    write_catalog(copy.catalog, OLD_CATALOG)
    create_old_database(copy.database)
    copy.start_ok()
    _drop_column(copy.database)
    copy.columns = _columns(copy.database)
    with closing(sqlite3.connect(copy.database)) as connection:
        for table in TABLES:
            others = ", ".join(name for name in copy.columns[table] if name != "id")
            for number in (2, 3):
                connection.execute(f"INSERT INTO {table} (id, {others}) SELECT {number}, {others} FROM {table} WHERE id = 1")
        connection.commit()
    assert all(COLUMN not in names for names in copy.columns.values())
    copy.before = _rows(copy.database, copy.columns)
    assert all(len(copy.before[table]) == 3 for table in TABLES)
    return copy


def assert_only_the_columns_were_added(backend):
    expected = {table: sorted([*names, COLUMN] if table in TABLES else names) for table, names in backend.columns.items()}
    assert {table: sorted(names) for table, names in _columns(backend.database).items()} == expected
    assert _rows(backend.database, backend.columns) == backend.before


def test_a_new_database_has_the_columns(tmp_path):
    copy = BackendCopy(tmp_path)
    write_catalog(copy.catalog, OLD_CATALOG)
    copy.start_ok()
    columns = _columns(copy.database)
    assert [COLUMN in columns[table] for table in TABLES] == [True, True]


def test_an_old_database_gains_the_columns_and_its_rows_are_version_1(backend):
    history = backend.start_ok(HISTORY)
    assert_only_the_columns_were_added(backend)
    for table in TABLES:
        assert [entry.get(COLUMN) for entry in history[table]] == [1, 1, 1]


@pytest.mark.parametrize("missing", TABLES)
def test_a_start_that_stopped_halfway_is_finished_by_the_next_one(backend, missing):
    backend.start_ok()
    assert_only_the_columns_were_added(backend)
    _drop_column(backend.database, [missing])
    backend.start_ok()
    assert_only_the_columns_were_added(backend)


def test_starting_again_changes_nothing(backend):
    backend.start_ok()
    assert_only_the_columns_were_added(backend)
    with closing(sqlite3.connect(backend.database)) as connection:
        for table in TABLES:
            connection.execute(f"UPDATE {table} SET {COLUMN} = 7 WHERE id = 2")
        connection.commit()
    before = backend.database.read_bytes()
    backend.start_ok()
    assert backend.database.read_bytes() == before


@contextmanager
def writes_wait(backend, seconds=1.5):
    """Nobody can write until a moment after the workers are let go, so all of them have looked
    at the old columns by then. Reading works, and SQLite waits 5 seconds for a lock."""
    def hold():
        with closing(sqlite3.connect(backend.database, isolation_level=None)) as connection:
            connection.execute("BEGIN IMMEDIATE")
            held.set()
            while not stop.is_set() and not list(backend.root.parent.glob("go-*")):
                time.sleep(0.01)
            stop.wait(seconds)
            connection.execute("ROLLBACK")

    held, stop = threading.Event(), threading.Event()
    thread = threading.Thread(target=hold)
    thread.start()
    held.wait()
    try:
        yield
    finally:
        stop.set()
        thread.join()


@pytest.mark.parametrize("wait", [writes_wait, lambda _backend: nullcontext()], ids=["same-step", "free"])
def test_workers_starting_together_add_the_columns_once(backend, wait):
    with wait(backend):
        runs = backend.start_together(WORKERS)
    assert all(run.started for run in runs), next(run.output for run in runs if not run.started)
    assert_only_the_columns_were_added(backend)

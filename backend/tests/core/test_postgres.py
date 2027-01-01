"""Starting on PostgreSQL, and connections that the server closed (docs/decisions/0038-hosting-on-free-plans.md).

Each test starts the real app in its own process on an empty database of TEST_POSTGRES_URL, whose address is
written as Neon shows it. Without that variable they are skipped. The same rules on SQLite: test_catalog_startup.py.
The tests of starting passed before 0038 and are regression guards.
"""
import pytest
from sqlalchemy import create_engine, insert, select, text
from sqlalchemy.pool import NullPool

from app.db.database import Base
from tests.core.catalog_backend import (
    CATALOG_TABLES, NEW_CATALOG, OLD_CATALOG, STATE_TABLE, STUDENT_TABLES, WEBSITE_CATALOG, BackendCopy, catalog_rows, file_hash, write_catalog,
)
from tests.core.synthetic_backend import empty_postgres, sqlalchemy_url

WORKERS = 6
ACCOUNT = {"username": "synthetic_neon", "email": "neon@example.com", "password": "synthetic-pass-1"}


class Backend(BackendCopy):
    def __init__(self, folder, address):
        super().__init__(folder)
        self.address = address
        self.engine = create_engine(sqlalchemy_url(address), poolclass=NullPool)
        write_catalog(self.catalog, OLD_CATALOG)

    def launch(self, script="", ready="", go="", **env):
        return super().launch(script, ready, go, **{"DATABASE_URL": self.address, **env})

    def rows(self, tables):
        with self.engine.connect() as connection:
            return {name: [dict(row) for row in connection.execute(
                select(Base.metadata.tables[name]).order_by(*Base.metadata.tables[name].primary_key)).mappings()] for name in tables}

    def versions(self):
        """When each row was written last, and where: these change even if it is written as it was."""
        with self.engine.connect() as connection:
            return {name: connection.execute(text(f"SELECT xmin::text, ctid::text FROM {name} ORDER BY ctid")).fetchall()
                    for name in (*CATALOG_TABLES, STATE_TABLE)}

    def execute(self, statement):
        with self.engine.begin() as connection:
            connection.execute(text(statement))

    def assert_catalog_copied(self):
        assert self.rows(CATALOG_TABLES) == catalog_rows(self.catalog)
        assert [row["sha256"] for row in self.rows([STATE_TABLE])[STATE_TABLE]] == [file_hash(self.catalog)]


@pytest.fixture
def backend(tmp_path):
    with empty_postgres() as address:
        yield Backend(tmp_path, address)


# --- Starting ---


def test_first_start_makes_the_tables_and_copies_the_catalog(backend):
    names = backend.start_ok("result = [u['name'] for u in client.get('/api/universities').json()['universities']]")
    assert sorted(names) == ["Synthetic Alpha", "Synthetic Beta", "Synthetic Gamma"]
    backend.assert_catalog_copied()
    assert backend.rows(STUDENT_TABLES) == {table: [] for table in STUDENT_TABLES}


def test_the_websites_own_catalog_fits_in_postgresql(backend):
    backend.catalog.write_bytes(WEBSITE_CATALOG.read_bytes())
    backend.start_ok()
    backend.assert_catalog_copied()
    assert backend.rows(["programs"])["programs"]


def test_a_restart_writes_nothing_and_a_changed_catalog_replaces_every_row_but_no_student(backend):
    registered = f"result = client.post('/api/auth/register', json={ACCOUNT!r}).status_code"
    assert backend.start_ok(registered) == 200
    backend.execute("UPDATE universities SET city = 'Edited locally' WHERE id = 3")
    before, students = backend.versions(), backend.rows(STUDENT_TABLES)
    backend.start_ok()
    assert backend.versions() == before
    assert len(students["student_profiles"]) == 1
    for catalog in (NEW_CATALOG, OLD_CATALOG):
        write_catalog(backend.catalog, catalog)
        backend.start_ok()
        backend.assert_catalog_copied()
    assert backend.rows(STUDENT_TABLES) == students


def test_a_catalog_that_cannot_be_copied_keeps_the_previous_one(backend):
    backend.start_ok()
    before = backend.versions()
    write_catalog(backend.catalog, {**NEW_CATALOG, "courses": [*NEW_CATALOG["courses"], {"id": 40, "program_id": 30}]})
    failed = backend.start()
    assert not failed.started and "catalog.db" in failed.output
    assert backend.address not in failed.output
    assert backend.versions() == before


@pytest.mark.parametrize("round", range(3))
def test_processes_starting_together_on_an_empty_database(backend, round):
    runs = backend.start_together(WORKERS)
    assert all(run.started for run in runs), next(run.output for run in runs if not run.started)
    backend.assert_catalog_copied()


def test_processes_starting_together_copy_a_changed_catalog_once(backend):
    backend.start_ok()
    # Large enough that every process sees the old hash before the first copy is finished.
    courses = [{"id": number, "program_id": 30, "name": f"Course {number}"} for number in range(1, 30_001)]
    write_catalog(backend.catalog, {**NEW_CATALOG, "courses": courses})
    runs = backend.start_together(WORKERS)
    assert all(run.started for run in runs), next(run.output for run in runs if not run.started)
    backend.assert_catalog_copied()
    with backend.engine.connect() as connection:
        written = connection.scalar(text("SELECT count(DISTINCT xmin::text) FROM courses"))
        made = connection.scalar(text("SELECT last_value FROM pg_sequences WHERE sequencename = 'courses_id_seq'"))
    assert written == 1 and made is None, "the IDs of the file are used"


def test_an_older_database_gets_the_columns_it_lacks(backend):
    """As test_quiz_version_columns.py does for SQLite."""
    added = {"quiz_results": "quiz_version", "saved_quiz_attempts": "quiz_version", "student_profiles": "reminder_days",
             "student_application_dates": "created_at"}
    backend.start_ok()
    with backend.engine.begin() as connection:
        connection.execute(insert(Base.metadata.tables["student_profiles"]).values(id=5, username="synthetic_old"))
    for table, column in added.items():
        backend.execute(f"ALTER TABLE {table} DROP COLUMN {column}")
    runs = backend.start_together(3)
    assert all(run.started for run in runs), next(run.output for run in runs if not run.started)
    [student] = backend.rows([*added])["student_profiles"]
    assert (student["username"], student["reminder_days"]) == ("synthetic_old", None)


# --- Connections ---


def test_the_first_request_after_the_server_closed_the_connections_works(backend):
    """Neon closes them when nobody visits for a while. Several are open, and each must be checked."""
    script = f"""
import psycopg
from concurrent.futures import ThreadPoolExecutor
from app.db.database import engine

with psycopg.connect({backend.address!r}, autocommit=True) as server:
    def close_all():
        rows = server.execute("SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()")
        return rows.rowcount

    held = [engine.connect() for _ in range(3)]
    for connection in held:
        connection.close()
    assert engine.pool.checkedin() >= 3
    result = [close_all() >= 3, client.get("/api/stats").status_code]
    close_all()
    result.append(client.post("/api/auth/register", json={ACCOUNT!r}).status_code)
    close_all()
    result.append(client.post("/api/auth/login", json={ACCOUNT!r}).status_code)
    close_all()
    result += [client.get("/api/universities").status_code for _ in range(4)]
"""
    assert backend.start_ok(script) == [True, *[200] * 7]


def test_the_health_checks_work_while_the_server_is_away(backend):
    """Regression guard: they open no connection."""
    assert backend.start_ok(f"""
import psycopg
from app.db.database import engine

engine.dispose()
with psycopg.connect({backend.address!r}, autocommit=True) as server:
    statuses = [client.get(path).status_code for path in ("/", "/api/health")]
    [others] = server.execute("SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()").fetchone()
result = [statuses, others]
""") == [[200, 200], 0]

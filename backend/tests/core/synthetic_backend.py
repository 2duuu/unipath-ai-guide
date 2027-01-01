"""A temporary database and an observed app for the login limit and internal error tests.

Without TEST_POSTGRES_URL it is a new SQLite file. With it, it is an empty PostgreSQL database on that
server (docs/decisions/0038-hosting-on-free-plans.md). Each process has a database of its own there, made
at its first test. Its tables are made once and emptied before each test, which is ten times
faster than making them again.
"""
import atexit
import os
import sqlite3
from contextlib import closing, contextmanager
from functools import cache
from itertools import count
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, text
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool, QueuePool

from app.db.database import Base, SessionLocal, engine
from app.main import app

POSTGRES_URL = os.environ.get("TEST_POSTGRES_URL", "").strip()


class TemporaryDatabase:
    """Reads and changes here do not go through the app or its connections."""

    dialect = "sqlite"
    missing_table_error = "OperationalError"

    def __init__(self, url):
        self.url = url
        self.engine = create_engine(url, poolclass=QueuePool, pool_size=3, max_overflow=0, pool_timeout=0.1)
        self.fail_on = None  # called with each SQL statement; raises to simulate a failure
        self.connections = []

        # Keep every connection referenced: only an explicit release returns it to the pool.
        @event.listens_for(self.engine, "checkout")
        def keep_alive(_dbapi_connection, _record, connection):
            self.connections.append(connection)

        @event.listens_for(self.engine, "before_cursor_execute")
        def before_execute(_connection, _cursor, statement, *_):
            if self.fail_on:
                self.fail_on(statement)

    def execute(self, statement, **values):
        """One statement, with values written as :name."""
        other = create_engine(self.url, poolclass=NullPool)
        with other.begin() as connection:
            result = connection.execute(text(statement), values)
            return [tuple(row) for row in result] if result.returns_rows else []


class SqliteDatabase(TemporaryDatabase):
    def __init__(self, path):
        super().__init__(f"sqlite:///{path}")
        self.path = path

    def rows(self):
        """Every row of every table, read from the file, not through the app."""
        with closing(sqlite3.connect(self.path)) as connection:
            return {table: connection.execute(f'SELECT * FROM "{table}"').fetchall() for table in self._tables(connection)}

    @staticmethod
    def _tables(connection):
        return [name for (name,) in connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")]

    def drop_tables(self):
        with closing(sqlite3.connect(self.path)) as connection:
            for table in self._tables(connection):
                connection.execute(f'DROP TABLE "{table}"')
            connection.commit()

    def refuse_inserts(self, table):
        """The database refuses every new row, whatever code writes it."""
        self.execute(f"CREATE TRIGGER refuse_{table} BEFORE INSERT ON {table} BEGIN SELECT RAISE(ABORT, 'synthetic'); END")

    def write_elsewhere(self):
        """Take the write lock as another worker, or say why that fails at once."""
        other = sqlite3.connect(self.path, timeout=0, isolation_level=None)
        try:
            other.execute("BEGIN IMMEDIATE")
            other.execute("ROLLBACK")
            return "possible"
        except sqlite3.OperationalError as error:
            return str(error)
        finally:
            other.close()

    def snapshot(self):
        """A function that puts everything back as it is now."""
        content = Path(self.path).read_bytes()

        def restore():
            self.engine.dispose()
            Path(self.path).write_bytes(content)

        return restore


class PostgresDatabase(TemporaryDatabase):
    dialect = "postgresql"
    missing_table_error = "ProgrammingError"

    def __init__(self, server):
        super().__init__(server.url)
        self._server = server
        self._admin = server.admin

    def rows(self):
        """Every row of every table in the order of its key. JSON is text, as in SQLite."""
        there = self._server.tables()
        return {
            table.name: self._admin.execute(
                f'SELECT * FROM "{table.name}" ORDER BY {", ".join(column.name for column in table.primary_key)}').fetchall()
            for table in Base.metadata.sorted_tables if table.name in there
        }

    def drop_tables(self):
        """Out of sight is enough, and can be undone for the next test."""
        self._admin.execute("ALTER SCHEMA public RENAME TO hidden")
        self._admin.execute("CREATE SCHEMA public")

    def refuse_inserts(self, table):
        self._admin.execute("""
            CREATE OR REPLACE FUNCTION refuse_row() RETURNS trigger LANGUAGE plpgsql
            AS $$ BEGIN RAISE EXCEPTION 'synthetic'; END $$""")
        self._admin.execute(f"CREATE TRIGGER refuse BEFORE INSERT ON {table} FOR EACH ROW EXECUTE FUNCTION refuse_row()")

    def write_elsewhere(self):
        """Lock every table against other writers, as SQLite's write lock does."""
        import psycopg

        tables = ", ".join(table.name for table in Base.metadata.sorted_tables)
        try:
            with self._admin.transaction():
                self._admin.execute(f"LOCK TABLE {tables} IN SHARE ROW EXCLUSIVE MODE NOWAIT")
            return "possible"
        except psycopg.errors.LockNotAvailable as error:
            return str(error)

    def snapshot(self):
        content = {
            table.name: self._admin.execute(f'SELECT * FROM "{table.name}"').fetchall() for table in Base.metadata.sorted_tables}
        next_ids = self._admin.execute("SELECT sequencename, COALESCE(last_value, 0) FROM pg_sequences WHERE schemaname = 'public'").fetchall()

        def restore():
            self.engine.dispose()
            self._server.empty()
            for table, rows in content.items():
                if rows:
                    places = ", ".join(["%s"] * len(rows[0]))
                    self._admin.cursor().executemany(f'INSERT INTO "{table}" VALUES ({places})', rows)
            for name, last in next_ids:
                if last:
                    self._admin.execute("SELECT setval(%s::regclass, %s)", (name, last))

        return restore


class PostgresServer:
    """This process's database on the server of TEST_POSTGRES_URL. It is removed at the end."""

    def __init__(self):
        import psycopg
        from psycopg.types.json import set_json_loads

        server = make_url(POSTGRES_URL).set(drivername="postgresql")
        name = f"unihub_test_{os.environ.get('PYTEST_XDIST_WORKER', 'main')}_{os.getpid()}"
        self.url = server.set(drivername="postgresql+psycopg", database=name)
        self._main = psycopg.connect(server.render_as_string(hide_password=False), autocommit=True)
        self._main.execute(f"CREATE DATABASE {name} TEMPLATE template0 ENCODING 'UTF8'")
        # Nobody needs these rows after a crash, and not waiting for the disk is much faster.
        self._main.execute(f"ALTER DATABASE {name} SET synchronous_commit = off")
        self.admin = psycopg.connect(server.set(database=name).render_as_string(hide_password=False), autocommit=True)
        set_json_loads(lambda content: content if isinstance(content, str) else content.decode(), self.admin)
        self._create_tables()
        self.in_use = False
        atexit.register(self._remove, name)

    def _remove(self, name):
        self.admin.close()
        self._main.execute(f"DROP DATABASE IF EXISTS {name} WITH (FORCE)")
        self._main.close()

    def _create_tables(self):
        Base.metadata.create_all(bind=create_engine(self.url, poolclass=NullPool))

    def tables(self):
        return {name for (name,) in self.admin.execute("SELECT tablename FROM pg_tables WHERE schemaname = 'public'")}

    def empty(self):
        """Every table as new, also after a test that left a connection open, a trigger or no tables."""
        self.admin.execute(
            "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid()")
        if self.admin.execute("SELECT 1 FROM pg_namespace WHERE nspname = 'hidden'").fetchone():
            self.admin.execute("DROP SCHEMA public CASCADE")
            self.admin.execute("ALTER SCHEMA hidden RENAME TO public")
        self.admin.execute("DROP FUNCTION IF EXISTS refuse_row() CASCADE")
        used = [name for (name,) in self.admin.execute(
            "SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND pg_relation_size(oid) > 0")]
        if used:
            self.admin.execute(f"TRUNCATE {', '.join(used)} CASCADE")
        self.admin.execute("SELECT setval(seqrelid::regclass, 1, false) FROM pg_sequence")
        if self.tables() != set(Base.metadata.tables):  # a test removed some, or added its own
            self.admin.execute("DROP SCHEMA public CASCADE")
            self.admin.execute("CREATE SCHEMA public")
            self._create_tables()


postgres_server = cache(PostgresServer)
_numbers = count()


@contextmanager
def empty_postgres():
    """The address of an empty PostgreSQL database without tables, written as Neon shows it. For
    tests that start the app or a script in its own process."""
    if not POSTGRES_URL:
        pytest.skip("needs TEST_POSTGRES_URL, the address of an empty PostgreSQL server")
    import psycopg

    server = make_url(POSTGRES_URL).set(drivername="postgresql")
    name = f"unihub_start_{os.environ.get('PYTEST_XDIST_WORKER', 'main')}_{os.getpid()}_{next(_numbers)}"
    with psycopg.connect(server.render_as_string(hide_password=False), autocommit=True) as connection:
        connection.execute(f"CREATE DATABASE {name} TEMPLATE template0 ENCODING 'UTF8'")
        try:
            yield server.set(database=name).render_as_string(hide_password=False)
        finally:
            connection.execute(f"DROP DATABASE {name} WITH (FORCE)")


def sqlalchemy_url(address):
    """The same address for SQLAlchemy, with the driver that the app uses."""
    url = make_url(address)
    return url.set(drivername="postgresql+psycopg") if url.drivername in ("postgres", "postgresql") else url


@contextmanager
def temporary_database(path):
    """An empty database with the app's tables, which the app uses until the end. `path` is only for SQLite."""
    server = postgres_server() if POSTGRES_URL else None
    if server:
        assert not server.in_use, "a test can have only one temporary database at a time"
        server.in_use = True
        server.empty()
        database = PostgresDatabase(server)
    else:
        database = SqliteDatabase(path)
        Base.metadata.create_all(bind=database.engine)
    SessionLocal.configure(bind=database.engine)
    try:
        yield database
    finally:
        SessionLocal.configure(bind=engine)
        database.connections.clear()
        database.engine.dispose()
        if server:
            server.in_use = False


class ObservedApp:
    """Passes requests to the app and records what a client cannot see."""

    def __init__(self, database):
        self.database = database
        self.held = []  # connections still held as each response ended
        self.escaped = []  # exceptions the server would receive, and log with a traceback

    async def __call__(self, scope, receive, send):
        async def observed_send(message):
            if message["type"] == "http.response.body" and not message.get("more_body"):
                self.held.append(self.database.engine.pool.checkedout())
            await send(message)

        try:
            await app(scope, receive, observed_send)
        except Exception as error:
            self.escaped.append(type(error).__name__)
            raise

    def client(self, address="203.0.113.1"):
        return TestClient(self, raise_server_exceptions=False, client=(address, 50000))

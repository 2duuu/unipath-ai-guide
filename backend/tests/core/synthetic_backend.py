"""A temporary database and an observed app for the login limit and internal error tests."""
import sqlite3
from contextlib import contextmanager

from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.pool import QueuePool

from app.db.database import Base, SessionLocal, engine
from app.main import app


class TemporaryDatabase:
    def __init__(self, path):
        self.path = path
        self.engine = create_engine(
            f"sqlite:///{path}", poolclass=QueuePool, pool_size=3, max_overflow=0, pool_timeout=0.1
        )
        self.fail_on = None  # called with each SQL statement; raises to simulate a failure
        self._connections = []

        # Keep every connection referenced: only an explicit release returns it to the pool.
        @event.listens_for(self.engine, "checkout")
        def keep_alive(_dbapi_connection, _record, connection):
            self._connections.append(connection)

        @event.listens_for(self.engine, "before_cursor_execute")
        def before_execute(_connection, _cursor, statement, *_):
            if self.fail_on:
                self.fail_on(statement)

    def rows(self):
        """Every row of every table, read from the file, not through the app."""
        with sqlite3.connect(self.path) as connection:
            tables = [name for (name,) in connection.execute(
                "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")]
            return {table: connection.execute(f'SELECT * FROM "{table}"').fetchall() for table in tables}


@contextmanager
def temporary_database(path):
    database = TemporaryDatabase(path)
    Base.metadata.create_all(bind=database.engine)
    SessionLocal.configure(bind=database.engine)
    try:
        yield database
    finally:
        SessionLocal.configure(bind=engine)
        database._connections.clear()
        database.engine.dispose()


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

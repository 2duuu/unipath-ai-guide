"""The backup: `python -m scripts.copy_database` (docs/decisions/0038-hosting-on-free-plans.md, "Backup").

The script runs in its own process, on a copy of the backend, so a mistake in it cannot reach a local database.
Every row is invented. Copies from or to PostgreSQL need TEST_POSTGRES_URL; from one SQLite file to another
they always run. What a target of each kind holds is read with SQLAlchemy, not with the app.
"""
import re
import shutil
import subprocess
import sys
from contextlib import ExitStack
from datetime import datetime

import pytest
from sqlalchemy import JSON, Boolean, DateTime, Float, Integer, create_engine, insert, inspect, select, text
from sqlalchemy.pool import NullPool

from app.db.database import Base
from tests.core.catalog_backend import BACKEND, OLD_CATALOG, BackendCopy, write_catalog
from tests.core.synthetic_backend import empty_postgres, sqlalchemy_url

MARK = "zz_private"  # in every text of a row
SECRET = "synthetic-secret-77b1"  # the password in the addresses; the server for the tests accepts any
TABLES = {table.name: table for table in Base.metadata.sorted_tables}
# More than one row in some tables, and none in one, so that the numbers in the output differ.
COUNTS = {name: 1 for name in TABLES} | {"student_profiles": 3, "universities": 4, "student_cv_parts": 2, "llm_pauses": 0}


class Place:
    """A database that the script reads or writes."""

    def __init__(self, address, file=None):
        self.address, self.file = address, file
        self.engine = create_engine(sqlalchemy_url(address), poolclass=NullPool)

    def create_tables(self):
        Base.metadata.create_all(bind=self.engine)

    def rows(self):
        """Every row by table, or nothing for tables that are not there."""
        there = set(inspect(self.engine).get_table_names())
        with self.engine.connect() as connection:
            return {name: [dict(row) for row in connection.execute(select(table).order_by(*table.primary_key)).mappings()]
                    for name, table in TABLES.items() if name in there}

    def execute(self, statement, **values):
        with self.engine.begin() as connection:
            connection.execute(text(statement), values)

    def add(self, name, /, **values):
        with self.engine.begin() as connection:
            connection.execute(insert(TABLES[name]).values(**values))

    def refuse_rows(self, table):
        if self.file:
            self.execute(f"CREATE TRIGGER refuse BEFORE INSERT ON {table} BEGIN SELECT RAISE(ABORT, 'synthetic refusal'); END")
        else:
            self.execute("CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic refusal'; END $$")
            self.execute(f"CREATE TRIGGER refuse BEFORE INSERT ON {table} FOR EACH ROW EXECUTE FUNCTION refuse()")


def _value(table, column, number):
    """A value that shows whether its type survives. The last row has an ID far away, and its optional values are empty."""
    last = number == COUNTS[table.name]
    if column.foreign_keys:
        return 1
    if column.primary_key and isinstance(column.type, Integer):
        return 987_654_321 if last and number > 1 else number
    if last and number > 1 and column.nullable:
        return None
    for kind, value in (
        (JSON, {"text": f"{MARK} ăîșț 🎓", "list": [1, 2.5, None, True, []], "empty": {}}), (Boolean, number % 2 == 1), (Integer, 40 + number),
        (Float, 0.1 + number), (DateTime, datetime(2026, 12, 31, 23, 59, 58, 123456)),
    ):
        if isinstance(column.type, kind):
            return value
    return f"{MARK} {column.name} {number} „Știință”\n\\ 100% 'x'"


def _fill(place):
    place.create_tables()
    with place.engine.begin() as connection:
        for name, table in TABLES.items():
            for number in range(1, COUNTS[name] + 1):
                connection.execute(insert(table).values({column.name: _value(table, column, number) for column in table.columns}))


DIRECTIONS = [("sqlite", "sqlite"), ("sqlite", "postgresql"), ("postgresql", "sqlite")]
directions = pytest.mark.parametrize("kinds", DIRECTIONS, ids=[" to ".join(kinds) for kinds in DIRECTIONS])


@pytest.fixture
def places(tmp_path, kinds):
    """The source, with rows in its tables, and the target, which is empty and has no tables."""
    with ExitStack() as stack:
        found = []
        for name, kind in zip(("source", "target"), kinds):
            if kind == "sqlite":
                file = tmp_path / f"{name}-{SECRET}.db"
                found.append(Place(f"sqlite:///{file}", file))
            else:
                address = stack.enter_context(empty_postgres())
                found.append(Place(re.sub(r"//([^:@]+)(:[^@]*)?@", rf"//\1:{SECRET}@", address)))
        _fill(found[0])
        yield found


@pytest.fixture
def script(tmp_path):
    (tmp_path / "copy").mkdir()
    backend = BackendCopy(tmp_path / "copy")
    shutil.copytree(BACKEND / "scripts", backend.root / "scripts")
    write_catalog(backend.catalog, OLD_CATALOG)

    def run(source, target, **settings):
        """None leaves a variable unset. The result's `text` is everything that was printed."""
        settings = {"COPY_FROM": source, "COPY_TO": target, "PATH": "", **settings}
        result = subprocess.run(
            [sys.executable, "-W", "ignore", "-m", "scripts.copy_database"], cwd=backend.root, capture_output=True, text=True,
            env={name: value for name, value in settings.items() if value is not None}, timeout=60)
        result.text = result.stdout + result.stderr
        assert "No module named" not in result.text, result.text
        assert not (backend.data / "app.db").exists(), "the local database was opened"
        return result

    run.backend = backend
    return run


def _assert_private(result, *addresses):
    for hidden in (MARK, SECRET, "987654321", *addresses):
        assert hidden not in result.text, f"{hidden!r} was printed"


def _assert_refused(result, *addresses):
    assert result.returncode != 0, result.text
    _assert_private(result, *addresses)


def _assert_empty(place):
    assert {name: len(rows) for name, rows in place.rows().items() if rows} == {}


# --- A copy ---


@directions
@pytest.mark.parametrize("with_tables", [False, True], ids=["without tables", "with empty tables"])
def test_every_row_of_every_table_is_copied(places, script, with_tables):
    source, target = places
    if with_tables:
        target.create_tables()
    before = source.rows()
    file = source.file and source.file.read_bytes()
    assert {name: len(rows) for name, rows in before.items()} == COUNTS

    result = script(source.address, target.address)

    assert result.returncode == 0, result.text
    assert target.rows() == before
    assert source.rows() == before
    if source.file:
        assert source.file.read_bytes() == file
    for name, count in COUNTS.items():
        assert re.search(rf"(?m)^(.*\W)?{name}\W+(\D*\W)?{count}\b", result.stdout), f"no number for {name}: {result.stdout}"
    _assert_private(result, source.address, target.address)


@directions
def test_the_copy_has_the_indexes_and_rules_of_the_app(places, script):
    source, target = places
    assert script(source.address, target.address).returncode == 0
    made = inspect(target.engine)
    assert set(made.get_table_names()) >= set(TABLES)
    assert {index["name"] for name in TABLES for index in made.get_indexes(name)} >= {index.name for table in TABLES.values() for index in table.indexes}


@directions
def test_the_app_works_with_the_copy_and_gives_new_ids(places, script):
    source, target = places
    assert script(source.address, target.address).returncode == 0
    account = {"username": "synthetic_new", "email": "new@example.com", "password": "synthetic-pass-1"}
    user = script.backend.start_ok(
        f"result = client.post('/api/auth/register', json={account!r}).json()['user']", DATABASE_URL=target.address)
    assert user["id"] > 987_654_321
    kept = [row for row in target.rows()["student_profiles"] if row["id"] != user["id"]]
    assert kept == source.rows()["student_profiles"]


@pytest.mark.parametrize("kinds", [("sqlite", "postgresql")], ids=["sqlite to postgresql"])
def test_every_table_in_postgresql_gives_new_ids(places, script):
    source, target = places
    assert script(source.address, target.address).returncode == 0
    checked = []
    with target.engine.connect() as connection:
        for name, table in TABLES.items():
            counted = [column.name for column in table.primary_key if connection.scalar(
                text("SELECT pg_get_serial_sequence(:table, :column)"), {"table": name, "column": column.name})]
            for column in counted:
                highest = connection.scalar(text(f"SELECT coalesce(max({column}), 0) FROM {name}"))
                assert connection.scalar(text(f"SELECT nextval(pg_get_serial_sequence('{name}', '{column}'))")) > highest, name
                checked.append(name)
    assert len(checked) > 15


@pytest.mark.parametrize("scheme", ["postgres", "postgresql", "postgresql+psycopg"])
@pytest.mark.parametrize("kinds", [("sqlite", "postgresql")], ids=["sqlite to postgresql"])
def test_addresses_follow_the_rules_of_the_backend(places, script, scheme):
    source, target = places
    result = script(source.address, target.address.replace("postgresql", scheme, 1))
    assert result.returncode == 0, result.text
    assert target.rows() == source.rows()


# --- Nothing is copied ---


@directions
@pytest.mark.parametrize("table", ["universities", "login_failures", "catalog_state", "student_cost_exports"])
def test_a_target_that_has_a_row_is_refused(places, script, table):
    source, target = places
    target.create_tables()
    owner = {"student_profiles": 1} if TABLES[table].foreign_keys else {}
    for name in (*owner, table):
        target.add(name, **{column.name: _value(TABLES[name], column, 1) for column in TABLES[name].columns})
    before, kept = target.rows(), source.rows()
    _assert_refused(script(source.address, target.address), source.address, target.address)
    assert target.rows() == before
    assert source.rows() == kept


@directions
def test_a_second_copy_is_refused(places, script):
    source, target = places
    assert script(source.address, target.address).returncode == 0
    copied = target.rows()
    _assert_refused(script(source.address, target.address), source.address, target.address)
    assert target.rows() == copied


@directions
@pytest.mark.parametrize("table", ["student_profiles", list(TABLES)[-1]], ids=["at a table in the middle", "at the last table"])
def test_a_failure_halfway_copies_nothing(places, script, table):
    source, target = places
    target.create_tables()
    target.refuse_rows(table)
    before = source.rows()
    assert before[table], "the trigger needs a row"
    _assert_refused(script(source.address, target.address), source.address, target.address)
    _assert_empty(target)
    assert source.rows() == before


@pytest.mark.parametrize("kinds", [("sqlite", "postgresql")], ids=["sqlite to postgresql"])
def test_rows_that_postgresql_refuses_copy_nothing_and_are_not_printed(places, script):
    """SQLite does not check that an account exists. PostgreSQL does, and its error quotes the row."""
    source, target = places
    source.add("login_failures", id=7, key=f"{MARK} key", failed_at=1.5)
    source.add("student_cost_exports", id=7, student_profile_id=987_654_320, format="pdf", key=f"{MARK} key 7", created_at=MARK)
    result = script(source.address, target.address)
    _assert_refused(result, source.address, target.address)
    assert "987654320" not in result.text
    _assert_empty(target)


@pytest.mark.parametrize("kinds", DIRECTIONS[:1], ids=["sqlite to sqlite"])
def test_a_source_that_is_not_there_is_not_made(places, script, tmp_path):
    _, target = places
    missing = tmp_path / f"missing-{SECRET}.db"
    _assert_refused(script(f"sqlite:///{missing}", target.address), str(missing))
    assert not missing.exists()
    _assert_empty(target)


@pytest.mark.parametrize("kinds", DIRECTIONS[:1], ids=["sqlite to sqlite"])
@pytest.mark.parametrize("value", [None, "", " \t"], ids=["unset", "empty", "blank"])
@pytest.mark.parametrize("variable", ["COPY_FROM", "COPY_TO"])
def test_both_addresses_are_required(places, script, variable, value):
    """The local database does not take the place of a missing one, in no environment."""
    source, target = places
    addresses = {"COPY_FROM": source.address, "COPY_TO": target.address, variable: value}
    for settings in ({}, {"DATABASE_URL": f"sqlite:///{target.file}"}):
        result = script(addresses["COPY_FROM"], addresses["COPY_TO"], **settings)
        _assert_refused(result, source.address, target.address)
        assert variable in "\n".join(line for line in result.text.splitlines() if not line.startswith("  ")), result.text
    assert not target.file.exists() or target.rows() in ({}, {name: [] for name in TABLES})


@pytest.mark.parametrize("kinds", DIRECTIONS[:1], ids=["sqlite to sqlite"])
@pytest.mark.parametrize("address", [
    f"synthetic {SECRET}", f"postgres://synthetic_owner:{SECRET}@db.example.test:port/neondb", f"postgresql://synthetic_owner:{SECRET}@127.0.0.1:9/neondb",
], ids=["no address", "a port that is not a number", "a server that does not answer"])
@pytest.mark.parametrize("variable", ["COPY_FROM", "COPY_TO"])
def test_an_address_that_does_not_work_is_not_printed(places, script, variable, address):
    source, target = places
    addresses = {"COPY_FROM": source.address, "COPY_TO": target.address, variable: address}
    _assert_refused(script(addresses["COPY_FROM"], addresses["COPY_TO"]), address, source.address, target.address)

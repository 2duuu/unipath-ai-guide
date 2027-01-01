"""
Root test configuration.

app.db.database creates its engine at import time from DATABASE_URL. Set it here,
before any test module imports app code, so no test can ever bind to the real
working database (data/app.db), whatever order the test folders are collected in. The
value is the same one tests/extended_quiz/conftest.py sets (it is collected first), so
the existing suites keep their current behaviour.

Under pytest-xdist (`pytest -n auto`) each worker gets its own file, prefixed with
the worker id (gw0_test_unihub.db, ...), so workers never share one SQLite file. A
serial run has no PYTEST_XDIST_WORKER and keeps the plain name.

EXCHANGE_RATES_URL is empty, so neither the tests nor the servers that they start ever ask the
European Central Bank. tests/core/test_exchange_rates.py points it at a server of its own.

CATALOG_FILE of the machine running the tests is never used. A test that needs the test catalog
(tests/data/test_catalog.db, docs/decisions/0037) names it itself.
"""
import os
from pathlib import Path

_WORKER = os.environ.get("PYTEST_XDIST_WORKER")
_PREFIX = f"{_WORKER}_" if _WORKER else ""
TEST_DB_PATH = Path(__file__).resolve().parents[1] / "data" / f"{_PREFIX}test_unihub.db"

# A file left by an earlier run can have an older schema, which create_all never changes. Only
# this process's own test databases are removed, by name, before anything opens them.
for _name in ("test_unihub.db", "test_initial_quiz.db"):
    for _suffix in ("", "-journal", "-wal", "-shm"):
        TEST_DB_PATH.with_name(f"{_PREFIX}{_name}{_suffix}").unlink(missing_ok=True)

os.environ["DATABASE_URL"] = f"sqlite:///{TEST_DB_PATH}"
os.environ["EXCHANGE_RATES_URL"] = ""
os.environ.pop("CATALOG_FILE", None)


def pytest_collection_modifyitems(items):
    """Mark the tests that use `temporary_database` or `empty_postgres`, themselves or in a fixture,
    with `database`. Only these use PostgreSQL when TEST_POSTGRES_URL is set: `python -m pytest -m database`.
    A helper that opens one for a test is not noticed, so open it in the test or a fixture."""
    for item in items:
        definitions = item._fixtureinfo.name2fixturedefs.values() if hasattr(item, "_fixtureinfo") else ()
        functions = [item.function, *(definition.func for group in definitions for definition in group)]
        if any({"temporary_database", "empty_postgres"} & set(function.__code__.co_names)
               for function in functions if hasattr(function, "__code__")):
            item.add_marker("database")

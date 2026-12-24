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

A file left by an earlier run is deleted: `create_all` does not add new columns to it, so it
would fail tests after a change to the models.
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
TEST_DB_PATH.unlink(missing_ok=True)

"""CATALOG_FILE names another catalog, for tests only.

Contract: docs/decisions/0037-real-programs-in-the-catalog.md, "Which catalog is loaded". Every test
starts the real app in a separate process, on a copy of the backend (catalog_backend.py).
"""
import pytest

from tests.core.catalog_backend import CATALOG, NEW_CATALOG, OLD_CATALOG, BackendCopy, catalog_rows, write_catalog

SETTING = "CATALOG_FILE"


@pytest.fixture
def backend(tmp_path):
    copy = BackendCopy(tmp_path)
    write_catalog(copy.catalog, OLD_CATALOG)
    return copy


@pytest.fixture
def other(tmp_path):
    file = tmp_path / "another-name.db"
    write_catalog(file, NEW_CATALOG)
    return file


def assert_loaded(backend, file):
    assert catalog_rows(backend.database) == catalog_rows(file)


@pytest.mark.parametrize("setting", [None, ""])
def test_without_the_setting_the_websites_catalog_is_loaded(backend, setting):
    backend.start_ok(**{SETTING: setting})
    assert_loaded(backend, backend.catalog)


def test_the_setting_loads_the_named_file_and_changes_neither(backend, other):
    before = backend.catalog.read_bytes(), other.read_bytes()
    names = backend.start_ok(
        "result = sorted(u['name'] for u in client.get('/api/universities').json()['universities'])", **{SETTING: str(other)})
    assert names == ["Synthetic Alpha", "Synthetic Delta", "Synthetic Gamma"]
    assert_loaded(backend, other)
    assert (backend.catalog.read_bytes(), other.read_bytes()) == before


def test_the_named_file_is_enough(backend, other):
    """The website's catalog is not read then."""
    backend.catalog.unlink()
    backend.start_ok(**{SETTING: str(other)})
    assert_loaded(backend, other)
    assert not backend.catalog.exists()


def test_the_test_catalog_can_be_loaded(backend):
    listed = backend.start_ok(
        "result = [u['name'] for u in client.get('/api/universities').json()['universities']]", **{SETTING: str(CATALOG)})
    assert len(listed) == 89 and "Test Monolingual University" in listed
    assert_loaded(backend, CATALOG)


def test_removing_the_setting_brings_the_websites_catalog_back(backend, other):
    backend.start_ok(**{SETTING: str(other)})
    assert_loaded(backend, other)
    backend.start_ok()
    assert_loaded(backend, backend.catalog)


@pytest.mark.parametrize("environment", ["production", " Production "])
def test_production_does_not_start_with_the_setting(backend, other, environment):
    """APP_ENV is read as in docs/decisions/0008: letter case and spaces around it do not matter."""
    run = backend.start(**{SETTING: str(other), "APP_ENV": environment})
    assert not run.started
    assert SETTING in run.output


def test_production_refuses_the_websites_own_catalog_too(backend):
    run = backend.start(**{SETTING: str(backend.catalog), "APP_ENV": "production"})
    assert not run.started
    assert SETTING in run.output


@pytest.mark.parametrize("setting", [None, ""])
def test_production_starts_without_the_setting(backend, setting):
    backend.start_ok(**{SETTING: setting, "APP_ENV": "production"})
    assert_loaded(backend, backend.catalog)


def _without_courses(path):
    write_catalog(path, {table: rows for table, rows in NEW_CATALOG.items() if table != "courses"})


BAD = {
    "missing": lambda path: path.unlink(),
    "empty": lambda path: path.write_bytes(b""),
    "not a database": lambda path: path.write_text("<html>not a database</html>\n" * 200),
    "without a table": _without_courses,
    "a folder": lambda path: (path.unlink(), path.mkdir()),
}


@pytest.mark.parametrize("problem", BAD)
def test_a_missing_or_wrong_file_stops_the_start(backend, other, problem):
    """And the website's catalog does not silently take its place."""
    BAD[problem](other)
    run = backend.start(**{SETTING: str(other)})
    assert not run.started
    assert other.name in run.output
    if problem == "missing":
        assert not other.exists(), "opening the missing file created an empty one"


def test_a_wrong_file_leaves_the_loaded_catalog_as_it_was(backend, other):
    backend.start_ok()
    before = backend.database.read_bytes()
    BAD["not a database"](other)
    assert not backend.start(**{SETTING: str(other)}).started
    assert backend.database.read_bytes() == before

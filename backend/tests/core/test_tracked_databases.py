"""No student data in the repository (docs/decisions/0010-separate-student-data.md).

A tracked database is recognised by its content, so renaming a file does not hide it.
"""
import sqlite3
import subprocess
from contextlib import closing

import pytest

from app.db.database import Base
from tests.core.catalog_backend import (
    BACKEND, CATALOG, CATALOG_TABLES, OLD_CATALOG, STUDENT_TABLES, WEBSITE_CATALOG, write_catalog,
)

REPOSITORY = BACKEND.parent
SQLITE = b"SQLite format 3\x00"
# Rollback journals and write-ahead logs hold copies of database rows.
SIDE_FILES = (b"\xd9\xd5\x05\xf9\x20\xa1\x63\xd7", b"\x37\x7f\x06\x82", b"\x37\x7f\x06\x83")


def _git(folder, *arguments):
    return subprocess.run(
        ["git", "-c", "core.excludesFile=/dev/null", *arguments], cwd=folder, capture_output=True, check=False
    )


def _tables(content, folder):
    copy = folder / "tracked-copy.db"
    copy.write_bytes(content)
    with closing(sqlite3.connect(f"file:{copy}?mode=ro&immutable=1", uri=True)) as connection:
        names = connection.execute("SELECT name FROM sqlite_master WHERE type IN ('table', 'view')").fetchall()
    return {name for (name,) in names if not name.startswith("sqlite_")}


def forbidden_databases(repository, folder):
    """Tracked database files that hold anything but the catalog tables, and what they hold.

    Reads the version in Git's index, which is what a commit publishes."""
    listing = _git(repository, "ls-files", "-z", "--stage")
    assert listing.returncode == 0, listing.stderr.decode()
    found = {}
    for entry in filter(None, listing.stdout.decode().split("\0")):
        details, path = entry.split("\t", 1)
        mode, blob, _ = details.split()
        if mode == "160000":  # a submodule has no content here
            continue
        content = _git(repository, "cat-file", "blob", blob).stdout
        if content.startswith(SIDE_FILES):
            found[path] = ["journal"]
        elif content.startswith(SQLITE) and (extra := _tables(content, folder) - set(CATALOG_TABLES)):
            found[path] = sorted(extra)
    return found


def test_no_tracked_database_holds_student_tables(tmp_path):
    assert forbidden_databases(REPOSITORY, tmp_path) == {}


def test_a_student_database_is_found_whatever_its_name(tmp_path):
    """Checks the protection itself, on a temporary repository."""
    repository = tmp_path / "repository"
    repository.mkdir()
    _git(repository, "init")
    write_catalog(repository / "catalog.db", OLD_CATALOG)
    write_catalog(repository / "notes.txt", OLD_CATALOG)
    with closing(sqlite3.connect(repository / "notes.txt")) as connection:
        connection.execute("CREATE TABLE student_profiles (id INTEGER)")
        connection.commit()
    (repository / "copied-log").write_bytes(SIDE_FILES[1] + b"synthetic")
    (repository / "readme.md").write_text("SQLite format 3 is only mentioned here")
    assert _git(repository, "add", "--force", ".").returncode == 0

    assert forbidden_databases(repository, tmp_path) == {"notes.txt": ["student_profiles"], "copied-log": ["journal"]}


@pytest.mark.parametrize("catalog", [WEBSITE_CATALOG, CATALOG], ids=lambda path: path.name)
def test_catalog_file_is_tracked_and_has_no_leftovers_of_student_data(catalog):
    """Deleting tables leaves their rows readable in the file until it is rewritten (VACUUM)."""
    assert _git(REPOSITORY, "ls-files", "--error-unmatch", str(catalog)).returncode == 0, f"{catalog.name} is not tracked"
    content = catalog.read_bytes()
    with closing(sqlite3.connect(f"file:{catalog}?mode=ro&immutable=1", uri=True)) as connection:
        assert connection.execute("PRAGMA freelist_count").fetchone() == (0,)
    account_columns = {"password_hash", "reset_token"} & set(Base.metadata.tables["student_profiles"].columns.keys())
    leftovers = [text for text in ("$argon2", *STUDENT_TABLES, *sorted(account_columns)) if text.encode() in content]
    assert leftovers == []


@pytest.mark.parametrize("name", [
    "app.db", "app.db-journal", "app.db-wal", "app.db-shm", "app.db.backup", "unihub.db", "any-other.db",
    "app.sqlite", "app.sqlite3",
])
def test_working_databases_are_ignored(name):
    # --no-index: judge the rules even for a file that is tracked today.
    assert _git(REPOSITORY, "check-ignore", "--no-index", "-q", f"backend/data/{name}").returncode == 0


@pytest.mark.parametrize("path", [
    "backend/data/catalog.db", "backend/tests/data/test_catalog.db", "backend/data/real_programs.json",
    "backend/data/translations/university_descriptions.ro.json",
])
def test_catalog_files_are_not_ignored(path):
    assert _git(REPOSITORY, "check-ignore", "--no-index", "-q", path).returncode == 1


def test_unihub_db_is_no_longer_tracked():
    assert _git(REPOSITORY, "ls-files", "backend/data/unihub.db").stdout == b""

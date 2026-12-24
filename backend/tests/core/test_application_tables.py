"""Databases from before applications and own deadlines get the tables and keep everything else.

Contract: docs/decisions/0021-applications-and-deadlines.md. Every start is the real app in its
own process, on a synthetic database that holds student data.
"""
import sqlite3
from contextlib import closing

import pytest

from tests.core.catalog_backend import (
    CATALOG_TABLES, NEW_CATALOG, OLD_CATALOG, STATE_TABLE, BackendCopy, raw_rows, write_catalog,
)
from tests.core.test_catalog_startup import create_old_database, execute

# The student data of a database from before this feature.
EARLIER_TABLES = (
    "student_profiles", "feedback", "quiz_results", "invoices", "saved_quiz_attempts", "latest_results", "llm_usage",
    "login_failures",
)
SIGNED_IN = """
from app.core.security import create_access_token
headers = {"Authorization": "Bearer " + create_access_token({"user_id": 1})}
"""
ADD = SIGNED_IN + """
def add(url, **body):
    response = client.post(url, json=body, headers=headers)
    assert response.status_code == 201, (url, response.status_code)
    return response.json()

applications = [
    add("/api/applications", program_id=4),
    add("/api/applications", program_id=9),
    add("/api/applications", program_name="Știință", university_name="Synthetic typed"),
]
for application in applications:
    add("/api/application-dates", application_id=application["id"], title="Înscriere", date="2027-03-01",
        time="09:30", time_zone="Europe/Bucharest", note=None)
"""
READ = SIGNED_IN + """
response = client.get("/api/applications", headers=headers)
assert response.status_code == 200, response.status_code
result = response.json()
"""


@pytest.fixture
def backend(tmp_path):
    """A backend whose database is from before this feature, with a row in the older student tables."""
    copy = BackendCopy(tmp_path)
    write_catalog(copy.catalog, OLD_CATALOG)
    create_old_database(copy.database)
    copy.start_ok()
    with closing(sqlite3.connect(copy.database)) as connection:
        tables = {name for (name,) in connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")}
        for table in tables - {*EARLIER_TABLES, *CATALOG_TABLES, STATE_TABLE}:
            connection.execute(f'DROP TABLE "{table}"')
        connection.commit()
    execute(copy.database, "UPDATE student_profiles SET package_tier = 'application_prep'")
    return copy


def _names(overview):
    return [(item["program_name"], item["university_name"]) for item in overview["applications"]]


def test_an_old_database_gets_the_tables_and_keeps_its_data(backend):
    tables = (*EARLIER_TABLES, *CATALOG_TABLES, STATE_TABLE)
    before = raw_rows(backend.database, tables)
    assert len(before["student_profiles"]) == len(before["latest_results"]) == len(before["quiz_results"]) == 1

    assert backend.start_ok(READ) == {"can_edit": True, "applications": [], "dates": []}
    assert raw_rows(backend.database, tables) == before
    added = backend.start_ok(ADD + READ)
    assert (len(added["applications"]), len(added["dates"])) == (3, 3)
    assert backend.start_ok(READ) == added
    assert raw_rows(backend.database, tables) == before


@pytest.mark.parametrize("enforce_foreign_keys", [False, True], ids=["sqlite-default", "foreign-keys-enforced"])
def test_a_changed_catalog_keeps_applications_and_dates(backend, enforce_foreign_keys):
    """Program 4 gets another name and university, and program 9 is gone."""
    env = {"ENFORCE_FOREIGN_KEYS": "1"} if enforce_foreign_keys else {}
    added = backend.start_ok(ADD + READ, **env)
    write_catalog(backend.catalog, NEW_CATALOG)

    kept = backend.start_ok(READ, **env)

    assert _names(kept) == _names(added) == [
        ("Alpha program", "Synthetic Alpha"), ("Beta program", "Synthetic Beta"), ("Știință", "Synthetic typed")]
    assert kept["dates"] == added["dates"]

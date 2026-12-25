"""Databases from before applications, own deadlines and reminders get what they need and keep everything else.

Contracts: docs/decisions/0021-applications-and-deadlines.md and 0022-reminders-and-google-calendar.md.
Every start is the real app in its own process, on a synthetic database that holds student data.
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
REMINDERS = result.pop("reminder_days", None)
"""
READ_REMINDERS = READ + """
result = REMINDERS
"""
CHOOSE_3 = SIGNED_IN + """
response = client.put("/api/application-settings", json={"reminder_days": 3}, headers=headers)
assert response.status_code == 200, response.status_code
"""

# What a database from before reminders has: the tables of 0021, and these columns for an account.
APPLICATION_TABLES = ("student_applications", "student_application_dates")
ACCOUNT_COLUMNS = """
    id username password_hash is_verified reset_token reset_token_expiry last_login package_tier package_purchased_at
    package_expires_at name age email gpa academic_level fields_of_interest career_goals location_preference
    preferred_cities budget_max_eur program_duration language_preference extracurriculars languages needs_english_program
    quiz_answers matched_universities extended_profile_completed primary_specialization learning_style career_focus
    program_structure_preference course_preferences matched_programs created_at updated_at bac_score
""".split()  # create_old_database adds the last one


def _remove_later_parts(path, tables):
    """Leaves only these student tables, and the columns that an account had."""
    with closing(sqlite3.connect(path)) as connection:
        existing = {name for (name,) in connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")}
        for table in existing - {*tables, *CATALOG_TABLES, STATE_TABLE}:
            connection.execute(f'DROP TABLE "{table}"')
        for _, column, *_ in connection.execute("PRAGMA table_info(student_profiles)").fetchall():
            if column not in ACCOUNT_COLUMNS:
                connection.execute(f'ALTER TABLE student_profiles DROP COLUMN "{column}"')
        connection.commit()


def _earlier_data(path, tables=EARLIER_TABLES):
    """Every row of these student tables and the catalog; of an account only the columns that it had."""
    data = raw_rows(path, (*tables, *CATALOG_TABLES, STATE_TABLE))
    with closing(sqlite3.connect(path)) as connection:
        accounts = connection.execute(f"SELECT {', '.join(ACCOUNT_COLUMNS)} FROM student_profiles ORDER BY id").fetchall()
    return {**data, "student_profiles": accounts}


@pytest.fixture
def backend(tmp_path):
    """A backend whose database is from before this feature, with a row in the older student tables."""
    copy = BackendCopy(tmp_path)
    write_catalog(copy.catalog, OLD_CATALOG)
    create_old_database(copy.database)
    copy.start_ok()
    _remove_later_parts(copy.database, EARLIER_TABLES)
    execute(copy.database, "UPDATE student_profiles SET package_tier = 'application_prep'")
    return copy


def _names(overview):
    return [(item["program_name"], item["university_name"]) for item in overview["applications"]]


def test_an_old_database_gets_the_tables_and_keeps_its_data(backend):
    before = _earlier_data(backend.database)
    assert len(before["student_profiles"]) == len(before["latest_results"]) == len(before["quiz_results"]) == 1

    assert backend.start_ok(READ) == {"can_edit": True, "applications": [], "dates": []}
    assert _earlier_data(backend.database) == before
    added = backend.start_ok(ADD + READ)
    assert (len(added["applications"]), len(added["dates"])) == (3, 3)
    assert backend.start_ok(READ) == added
    assert _earlier_data(backend.database) == before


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


def _add_applications(backend):
    """The database as APPLY-1 left it: with its tables and entries, and nothing for reminders."""
    added = backend.start_ok(ADD + READ)
    _remove_later_parts(backend.database, (*EARLIER_TABLES, *APPLICATION_TABLES))
    return added


@pytest.mark.parametrize("prepare", [lambda backend: None, _add_applications], ids=["before-applications", "with-applications"])
def test_an_older_database_gets_reminders_7_days_before_and_keeps_the_choice(backend, prepare):
    added = prepare(backend) or {"can_edit": True, "applications": [], "dates": []}
    tables = (*EARLIER_TABLES, *(APPLICATION_TABLES if added["dates"] else ()))
    before = _earlier_data(backend.database, tables)
    assert len(before["student_profiles"]) == 1

    assert backend.start_ok(READ_REMINDERS) == 7
    assert backend.start_ok(READ) == added
    assert _earlier_data(backend.database, tables) == before
    backend.start_ok(CHOOSE_3)
    assert backend.start_ok(READ_REMINDERS) == 3
    assert backend.start_ok(READ) == added


def test_workers_starting_together_on_an_older_database_all_start(backend):
    _add_applications(backend)
    runs = backend.start_together(4)
    assert all(run.started for run in runs), next(run.output for run in runs if not run.started)
    assert backend.start_ok(READ_REMINDERS) == 7

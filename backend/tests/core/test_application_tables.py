"""Databases from before applications, own deadlines, reminders, documents, the CV, the letters and the requests for recommendation letters get what they need and keep everything else.

Contracts: docs/decisions/0021-applications-and-deadlines.md, 0022-reminders-and-google-calendar.md,
0024-document-checklist.md, 0028-cv-and-letter-training.md, 0029-cv-for-high-school-students.md, 0033-motivation-letter.md
and 0034-recommendation-letter.md.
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
DOCUMENTS = result.pop("documents", None)
result.pop("letters", None)  # in READ_LETTERS
result.pop("recommendations", None)  # in READ_RECOMMENDATIONS
"""
READ_REMINDERS = READ + """
result = REMINDERS
"""
READ_DOCUMENTS = READ + """
result = DOCUMENTS
"""
ADD_DOCUMENTS = READ + """
for application in result["applications"]:
    body = {"application_id": application["id"], "documents": [{"kind": "diploma"}, {"name": "Știință"}], "due_date": "2027-03-01"}
    response = client.post("/api/application-documents", json=body, headers=headers)
    assert response.status_code == 201, response.status_code
[document, *_] = client.get("/api/applications", headers=headers).json()["documents"]
body = {"kind": "diploma", "status": "ready", "due_date": None, "note": "Notă"}
response = client.put(f"/api/application-documents/{document['id']}", json=body, headers=headers)
assert response.status_code == 200, response.status_code
"""
READ_CV = SIGNED_IN + """
response = client.get("/api/training", headers=headers)
assert response.status_code == 200, response.status_code
result = response.json()
"""
WRITE_CV = SIGNED_IN + """
entry = {"title": "Știință", "place": "", "start": "2023", "end": "now", "details": "First\\nSecond"}
for part, content in {"education": [entry], "contact": {"name": "Synthetic", "email": "", "phone": ""}}.items():
    response = client.put(f"/api/training/cv/{part}", json={"content": content, "revision": None}, headers=headers)
    assert response.status_code == 200, response.status_code
"""
# The parts of 0029, in a database that already has the CV of 0028.
WRITE_AWARDS = SIGNED_IN + """
award = {"title": "Olimpiadă", "place": "", "start": "2025", "details": ""}
layout = {"order": ["skills", "education", "projects", "activities", "awards", "languages"], "design": "classic", "color": "green"}
for part, content in {"awards": [award], "layout": layout}.items():
    response = client.put(f"/api/training/cv/{part}", json={"content": content, "revision": None}, headers=headers)
    assert response.status_code == 200, response.status_code
"""
# The first application gets a letter, with one version in its history.
READ_LETTERS = SIGNED_IN + """
overview = client.get("/api/applications", headers=headers).json()
training = client.get("/api/training", headers=headers).json()
histories = [client.get(f"/api/training/letters/{each['id']}/history", headers=headers) for each in overview["applications"]]
assert [each.status_code for each in histories] == [200] * len(histories), [each.status_code for each in histories]
result = {"started": overview["letters"], "letters": training["letters"], "histories": [each.json()["history"] for each in histories]}
"""
WRITE_LETTER = SIGNED_IN + """
application = client.get("/api/applications", headers=headers).json()["applications"][0]["id"]
content = {"answers": [{"about": "part", "question": "Ce?", "answer": "Hărți"}], "text": "Știință", "draft": None}
response = client.put(f"/api/training/letters/{application}/field", json={"content": content, "revision": None}, headers=headers)
assert response.status_code == 200, response.status_code
"""
# The first application gets a request for a recommendation letter.
READ_RECOMMENDATIONS = SIGNED_IN + """
result = {
    "started": client.get("/api/applications", headers=headers).json()["recommendations"],
    "recommendations": client.get("/api/training", headers=headers).json()["recommendations"],
}
"""
WRITE_RECOMMENDATION = SIGNED_IN + """
application = client.get("/api/applications", headers=headers).json()["applications"][0]["id"]
response = client.put(f"/api/training/recommendations/{application}/request", json={"content": {"text": "Știință"}, "revision": None}, headers=headers)
assert response.status_code == 200, response.status_code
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
DATE_COLUMNS = "id student_profile_id application_id title date time time_zone note done".split()
DOCUMENT_TABLES = ("student_application_documents",)


def _remove_later_parts(path, tables):
    """Leaves only these student tables, and the columns that an account and a date had."""
    with closing(sqlite3.connect(path)) as connection:
        existing = {name for (name,) in connection.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")}
        for table in existing - {*tables, *CATALOG_TABLES, STATE_TABLE}:
            connection.execute(f'DROP TABLE "{table}"')
        for _, column, *_ in connection.execute("PRAGMA table_info(student_profiles)").fetchall():
            if column not in ACCOUNT_COLUMNS:
                connection.execute(f'ALTER TABLE student_profiles DROP COLUMN "{column}"')
        for _, column, *_ in connection.execute("PRAGMA table_info(student_application_dates)").fetchall():
            if column not in DATE_COLUMNS:
                connection.execute(f'ALTER TABLE student_application_dates DROP COLUMN "{column}"')
        connection.commit()


def _earlier_data(path, tables=EARLIER_TABLES):
    """Every row of these student tables and the catalog; of an account and a date only the columns that they had."""
    data = raw_rows(path, (*tables, *CATALOG_TABLES, STATE_TABLE))
    with closing(sqlite3.connect(path)) as connection:
        for table, columns in (("student_profiles", ACCOUNT_COLUMNS), ("student_application_dates", DATE_COLUMNS)):
            if table in data:
                data[table] = connection.execute(f"SELECT {', '.join(columns)} FROM {table} ORDER BY id").fetchall()
    return data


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
    """The database as APPLY-1 left it: with its tables and entries, nothing for reminders, and not when a date was added."""
    added = backend.start_ok(ADD + READ)
    _remove_later_parts(backend.database, (*EARLIER_TABLES, *APPLICATION_TABLES))
    return {**added, "dates": [{**date, "created_at": None} for date in added["dates"]]}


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


def test_a_date_from_before_the_column_never_gets_a_moment_and_a_new_one_does(backend):
    before = _add_applications(backend)
    assert len(before["dates"]) == 3
    changed = backend.start_ok(SIGNED_IN + """
keys = ("application_id", "title", "date", "time", "time_zone", "note")
[old, *_] = client.get("/api/applications", headers=headers).json()["dates"]
new = client.post("/api/application-dates", json={key: old[key] for key in keys}, headers=headers)
assert new.status_code == 201, new.status_code
body = {**{key: old[key] for key in keys}, "title": "Changed", "done": True}
response = client.put(f"/api/application-dates/{old['id']}", json=body, headers=headers)
assert response.status_code == 200, response.status_code
result = [old, response.json(), new.json()]
""")
    assert [date["created_at"] for date in changed[:2]] == [None, None]
    assert changed[2]["created_at"].endswith("Z")
    after = {date["id"]: date["created_at"] for date in backend.start_ok(READ)["dates"]}
    assert after == {**{date["id"]: None for date in before["dates"]}, changed[2]["id"]: changed[2]["created_at"]}


def test_workers_starting_together_on_an_older_database_all_start(backend):
    added = _add_applications(backend)
    runs = backend.start_together(4)
    assert all(run.started for run in runs), next(run.output for run in runs if not run.started)
    assert backend.start_ok(READ_REMINDERS) == 7
    assert backend.start_ok(READ) == added


@pytest.mark.parametrize("prepare", [lambda backend: backend.start_ok(ADD), _add_applications], ids=["now", "with-applications"])
def test_an_older_database_gets_an_empty_checklist_and_keeps_documents_after_a_restart(backend, prepare):
    prepare(backend)
    # Whatever the table is called, a database from before this step does not have it.
    _remove_later_parts(backend.database, (*EARLIER_TABLES, *APPLICATION_TABLES))
    tables = (*EARLIER_TABLES, *APPLICATION_TABLES)
    before = _earlier_data(backend.database, tables)
    assert (len(before["student_applications"]), len(before["student_application_dates"])) == (3, 3)

    assert backend.start_ok(READ_DOCUMENTS) == []
    assert _earlier_data(backend.database, tables) == before
    entries = backend.start_ok(READ)

    added = backend.start_ok(ADD_DOCUMENTS + READ_DOCUMENTS)
    assert [(document["kind"], document["name"]) for document in added] == [("diploma", None), (None, "Știință")] * 3
    assert (added[0]["status"], added[0]["note"], added[1]["status"]) == ("ready", "Notă", "todo")
    assert backend.start_ok(READ_DOCUMENTS) == added
    assert backend.start_ok(READ) == entries
    assert _earlier_data(backend.database, tables) == before


def test_a_changed_catalog_keeps_the_documents(backend):
    backend.start_ok(ADD)
    added = backend.start_ok(ADD_DOCUMENTS + READ_DOCUMENTS)
    assert len(added) == 6
    write_catalog(backend.catalog, NEW_CATALOG)
    assert backend.start_ok(READ_DOCUMENTS) == added


def test_workers_starting_together_all_get_the_checklist(backend):
    _add_applications(backend)
    runs = backend.start_together(4)
    assert all(run.started for run in runs), next(run.output for run in runs if not run.started)
    assert backend.start_ok(READ_DOCUMENTS) == []


@pytest.mark.parametrize("prepare", [lambda backend: None, lambda backend: backend.start_ok(ADD + ADD_DOCUMENTS)],
                         ids=["before-applications", "with-documents"])
def test_an_older_database_gets_an_empty_cv_and_keeps_it_after_a_restart(backend, prepare):
    prepare(backend)
    tables = (*EARLIER_TABLES, *APPLICATION_TABLES, *DOCUMENT_TABLES)
    backend.start_ok()
    # Whatever the table is called, a database from before this step does not have it.
    _remove_later_parts(backend.database, tables)
    before = _earlier_data(backend.database, tables)
    assert len(before["student_profiles"]) == 1

    assert backend.start_ok(READ_CV) == {"can_edit": True, "cv": {}, "rephrase": False, "letters": {}, "recommendations": {}}
    assert _earlier_data(backend.database, tables) == before
    written = backend.start_ok(WRITE_CV + READ_CV)
    assert written["cv"]["education"]["content"][0]["title"] == "Știință"
    assert set(written["cv"]) == {"education", "contact"}
    write_catalog(backend.catalog, NEW_CATALOG)  # a new catalog leaves it alone too
    assert backend.start_ok(READ_CV) == written
    kept = _earlier_data(backend.database, tables)
    assert {name: kept[name] for name in tables} == {name: before[name] for name in tables}


def test_a_database_with_a_cv_takes_awards_and_a_layout_without_a_change_of_its_table(backend):
    earlier = backend.start_ok(WRITE_CV + READ_CV)["cv"]
    with closing(sqlite3.connect(backend.database)) as db:
        columns = [name for _, name, *_ in db.execute("PRAGMA table_info(student_cv_parts)")]
    assert columns == ["id", "student_profile_id", "part", "content", "revision", "saved_at"], "the table of 0028"
    written = backend.start_ok(WRITE_AWARDS + READ_CV)["cv"]
    assert set(written) == {*earlier, "awards", "layout"}
    assert {part: written[part] for part in earlier} == earlier
    assert backend.start_ok(READ_CV)["cv"] == written


def test_workers_starting_together_all_get_the_cv(backend):
    runs = backend.start_together(4)
    assert all(run.started for run in runs), next(run.output for run in runs if not run.started)
    assert backend.start_ok(READ_CV) == {"can_edit": True, "cv": {}, "rephrase": False, "letters": {}, "recommendations": {}}


def test_an_older_database_gets_letters_and_their_history_and_keeps_everything_else(backend):
    backend.start_ok(ADD + ADD_DOCUMENTS + WRITE_CV)
    tables = (*EARLIER_TABLES, *APPLICATION_TABLES, *DOCUMENT_TABLES, "student_cv_parts")
    # Whatever the two tables are called, a database from before this step does not have them.
    _remove_later_parts(backend.database, tables)
    before = _earlier_data(backend.database, tables)
    assert (len(before["student_applications"]), len(before["student_cv_parts"])) == (3, 2)

    assert backend.start_ok(READ_LETTERS) == {"started": [], "letters": {}, "histories": [[], [], []]}
    assert _earlier_data(backend.database, tables) == before
    written = backend.start_ok(WRITE_LETTER + READ_LETTERS)
    [application] = written["started"]
    assert written["letters"][str(application)]["field"]["content"]["text"] == "Știință"
    assert [len(history) for history in written["histories"]] == [1, 0, 0]
    write_catalog(backend.catalog, NEW_CATALOG)  # a new catalog leaves them alone too
    assert backend.start_ok(READ_LETTERS) == written
    kept = _earlier_data(backend.database, tables)
    assert {name: kept[name] for name in tables} == {name: before[name] for name in tables}


def test_an_older_database_gets_the_requests_and_keeps_everything_else(backend):
    backend.start_ok(ADD + ADD_DOCUMENTS + WRITE_CV + WRITE_LETTER)
    with closing(sqlite3.connect(backend.database)) as db:
        existing = {name for (name,) in db.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")}
    assert "student_recommendation_parts" in existing
    tables = tuple(sorted(existing - {"student_recommendation_parts", *CATALOG_TABLES, STATE_TABLE}))
    _remove_later_parts(backend.database, tables)
    before, letters = _earlier_data(backend.database, tables), backend.start_ok(READ_LETTERS)
    assert len(letters["started"]) == 1

    assert backend.start_ok(READ_RECOMMENDATIONS) == {"started": [], "recommendations": {}}
    assert _earlier_data(backend.database, tables) == before
    written = backend.start_ok(WRITE_RECOMMENDATION + READ_RECOMMENDATIONS)
    [application] = written["started"]
    assert written["recommendations"][str(application)]["request"]["content"] == {"text": "Știință"}
    write_catalog(backend.catalog, NEW_CATALOG)  # a new catalog leaves them alone too
    assert backend.start_ok(READ_RECOMMENDATIONS) == written
    assert backend.start_ok(READ_LETTERS) == letters
    kept = _earlier_data(backend.database, tables)
    assert {name: kept[name] for name in tables} == {name: before[name] for name in tables}

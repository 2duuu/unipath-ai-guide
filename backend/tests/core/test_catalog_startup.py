"""The catalog is copied from its own file into the working database at startup.

Contract: docs/decisions/0010-separate-student-data.md. Every test starts the real app in a
separate process, on a copy of the backend with its own catalog file and working database.
"""
import sqlite3
from contextlib import closing

import pytest
from sqlalchemy import Boolean, Float, Integer, JSON, create_engine

from app.core.security import hash_password
from app.db.database import Base
from tests.core.catalog_backend import (
    CATALOG,
    CATALOG_TABLES,
    NEW_CATALOG,
    OLD_CATALOG,
    STATE_TABLE,
    STUDENT_TABLES,
    BackendCopy,
    catalog_rows,
    digest,
    file_hash,
    raw_rows,
    write_catalog,
)

USERNAME, EMAIL, PASSWORD = "synthetic_old", "synthetic-old@example.com", "synthetic-pass-1"


@pytest.fixture
def backend(tmp_path):
    copy = BackendCopy(tmp_path)
    write_catalog(copy.catalog, OLD_CATALOG)
    return copy


def assert_catalog_copied(backend, database=None):
    database = database or backend.database
    assert catalog_rows(database) == catalog_rows(backend.catalog)
    state = raw_rows(database, [STATE_TABLE])[STATE_TABLE]
    assert state is not None, "the working database has no catalog_state table"
    assert len(state) == 1
    assert file_hash(backend.catalog) in state[0]


def execute(path, statement):
    with closing(sqlite3.connect(path)) as connection:
        connection.execute(statement)
        connection.commit()


def _synthetic_value(column):
    if column.primary_key or column.foreign_keys:
        return 1
    for kind, value in ((Boolean, True), (Integer, 3), (Float, 2.5), (JSON, ["synthetic", "ăîșț"])):
        if isinstance(column.type, kind):
            return value
    return f"synthetic {column.name}"


def create_old_database(path):
    """Like unihub.db: an outdated catalog and student data in one file, with unused old
    columns, and without the tables that were added later. All rows are synthetic."""
    later = {STATE_TABLE, "llm_usage", "login_failures"}
    engine = create_engine(f"sqlite:///{path}")
    tables = [table for name, table in Base.metadata.tables.items() if name not in later]
    Base.metadata.create_all(bind=engine, tables=tables)
    with engine.begin() as connection:
        for table in tables:
            if table.name in CATALOG_TABLES:
                for row in OLD_CATALOG[table.name]:
                    connection.execute(table.insert().values(row))
                continue
            row = {column.name: _synthetic_value(column) for column in table.columns}
            if table.name == "student_profiles":
                row.update(username=USERNAME, email=EMAIL, password_hash=hash_password(PASSWORD))
            connection.execute(table.insert().values(row))
    engine.dispose()
    execute(path, "ALTER TABLE universities ADD COLUMN avg_bac_score FLOAT")
    execute(path, "ALTER TABLE student_profiles ADD COLUMN bac_score FLOAT")
    execute(path, "UPDATE student_profiles SET bac_score = 9.5")


# --- First start ---


def test_first_start_copies_the_catalog_into_an_empty_database(backend):
    names = backend.start_ok("result = [u['name'] for u in client.get('/api/universities').json()['universities']]")
    assert sorted(names) == ["Synthetic Alpha", "Synthetic Beta", "Synthetic Gamma"]
    assert_catalog_copied(backend)
    assert raw_rows(backend.database, STUDENT_TABLES) == {table: [] for table in STUDENT_TABLES}


def test_default_working_database_is_app_db_and_other_files_are_untouched(backend):
    old = backend.data / "unihub.db"
    old.write_bytes(b"must not be opened")
    catalog = backend.catalog.read_bytes()

    backend.start_ok(DATABASE_URL=None)

    assert_catalog_copied(backend, backend.data / "app.db")
    assert old.read_bytes() == b"must not be opened"
    assert backend.catalog.read_bytes() == catalog
    assert {path.name for path in backend.data.iterdir()} == {"translations", "catalog.db", "unihub.db", "app.db"}


# --- Later starts ---


def test_restart_with_the_same_catalog_writes_nothing(backend):
    backend.start_ok()
    assert_catalog_copied(backend)
    # Local edits show that the rows are not silently rewritten.
    execute(backend.database, "UPDATE universities SET city = 'Edited locally' WHERE id = 3")
    before = backend.database.read_bytes()
    backend.start_ok()
    assert backend.database.read_bytes() == before


@pytest.mark.parametrize("enforce_foreign_keys", [False, True], ids=["sqlite-default", "foreign-keys-enforced"])
def test_changed_catalog_replaces_every_row(backend, enforce_foreign_keys):
    """PostgreSQL always enforces foreign keys; SQLite only when asked to."""
    env = {"ENFORCE_FOREIGN_KEYS": "1"} if enforce_foreign_keys else {}
    backend.start_ok(**env)
    execute(backend.database, "UPDATE universities SET city = 'Edited locally' WHERE id = 3")
    execute(backend.database, "INSERT INTO universities (id, name) VALUES (99, 'Added locally')")

    for catalog in (NEW_CATALOG, OLD_CATALOG):
        write_catalog(backend.catalog, catalog)
        backend.start_ok(**env)
        assert_catalog_copied(backend)


# --- Student data ---


def test_old_database_gets_the_new_catalog_and_keeps_its_accounts(backend):
    create_old_database(backend.database)
    before = raw_rows(backend.database, STUDENT_TABLES)
    write_catalog(backend.catalog, NEW_CATALOG)

    backend.start_ok()

    assert_catalog_copied(backend)
    after = raw_rows(backend.database, STUDENT_TABLES)
    assert after == {table: [] if rows is None else rows for table, rows in before.items()}
    login = {"username": USERNAME, "password": PASSWORD}
    script = f"result = client.post('/api/auth/login', json={login!r}).json().get('user', {{}}).get('email')"
    assert backend.start_ok(script) == EMAIL


def test_catalog_change_keeps_student_data_written_by_the_app(backend):
    account = {"username": USERNAME, "email": EMAIL, "password": PASSWORD}
    answers = [{"question_id": "fields_of_interest", "answer": ["stem"]}]
    backend.start_ok(f"""
signed_in = client.post('/api/auth/register', json={account!r}).json()
headers = {{'Authorization': 'Bearer ' + signed_in['access_token']}}
assert client.post('/api/submit/initial', json={{'answers': {answers!r}}}, headers=headers).status_code == 200
""")
    before = raw_rows(backend.database, STUDENT_TABLES)
    assert len(before["student_profiles"]) == 2 and len(before["quiz_results"]) == 1
    write_catalog(backend.catalog, NEW_CATALOG)

    backend.start_ok()

    assert_catalog_copied(backend)
    assert raw_rows(backend.database, STUDENT_TABLES) == before


# --- Failures ---

INVALID = {
    "course without a name": ("courses", {"id": 40, "program_id": 30}),
    "two universities with one name": ("universities", {"id": 40, "name": "Synthetic Delta"}),
}


@pytest.mark.parametrize("problem", INVALID)
def test_failure_halfway_keeps_the_previous_catalog(backend, problem):
    create_old_database(backend.database)
    backend.start_ok()
    assert_catalog_copied(backend)
    tables = (*CATALOG_TABLES, STATE_TABLE, *STUDENT_TABLES)
    before = raw_rows(backend.database, tables)

    table, row = INVALID[problem]
    write_catalog(backend.catalog, {**NEW_CATALOG, table: [*NEW_CATALOG[table], row]})
    failed = backend.start()

    assert not failed.started
    assert "catalog.db" in failed.output
    assert EMAIL not in failed.output
    assert raw_rows(backend.database, tables) == before

    write_catalog(backend.catalog, NEW_CATALOG)
    backend.start_ok()
    assert_catalog_copied(backend)


def _truncate(path):
    write_catalog(path, {**OLD_CATALOG, "courses": [
        {"id": number, "program_id": 4, "name": f"Synthetic course {number} " + "x" * 200} for number in range(1, 200)
    ]})
    path.write_bytes(path.read_bytes()[: path.stat().st_size // 2])


def _drop_courses(path):
    write_catalog(path, {table: rows for table, rows in OLD_CATALOG.items() if table != "courses"})


UNREADABLE = {
    "missing": lambda path: path.unlink(),
    "empty": lambda path: path.write_bytes(b""),
    "not a database": lambda path: path.write_text("<html>not a database</html>\n" * 200),
    "truncated": _truncate,
    "without a table": _drop_courses,
}


@pytest.mark.parametrize("first_start", [True, False], ids=["first-start", "later-start"])
@pytest.mark.parametrize("problem", UNREADABLE)
def test_unreadable_catalog_stops_the_start(backend, problem, first_start):
    if not first_start:
        backend.start_ok()
        assert_catalog_copied(backend)
        before = backend.database.read_bytes()
    UNREADABLE[problem](backend.catalog)

    failed = backend.start()

    assert not failed.started
    assert "catalog.db" in failed.output
    if problem == "missing":
        assert not backend.catalog.exists(), "opening the missing file created an empty one"
    if not first_start:
        assert backend.database.read_bytes() == before


# --- Several workers ---

WORKERS = 6


def _change_count(path):
    """SQLite's file change counter: it grows by one for each transaction that writes."""
    return int.from_bytes(path.read_bytes()[24:28], "big")


def test_workers_starting_together_on_an_empty_database(backend):
    runs = backend.start_together(WORKERS)
    assert all(run.started for run in runs), next(run.output for run in runs if not run.started)
    assert_catalog_copied(backend)


def test_workers_starting_together_copy_a_changed_catalog_once(backend):
    backend.start_ok()
    original = backend.database.read_bytes()
    # Large enough that every worker sees the old hash before the first copy is finished.
    courses = [{"id": number, "program_id": 30, "name": f"Course {number}"} for number in range(1, 30_001)]
    write_catalog(backend.catalog, {**NEW_CATALOG, "courses": courses})
    backend.start_ok()
    assert_catalog_copied(backend)
    after_one_worker = _change_count(backend.database)

    backend.database.write_bytes(original)
    runs = backend.start_together(WORKERS)

    assert all(run.started for run in runs), next(run.output for run in runs if not run.started)
    assert_catalog_copied(backend)
    assert _change_count(backend.database) == after_one_worker


# --- The real catalog ---

# Computed from unihub.db before it was removed. Update these only for an intended change to
# catalog.db, after reviewing that change.
REAL_CATALOG = {"universities": 89, "programs": 37, "courses": 203, "admission_criteria": 0}
REAL_CATALOG_DIGEST = "fbe740eb25ab63c7af2ec5fbf40da2742bd8f31f1fe22ed211d13be62c11817f"


def test_catalog_file_has_the_rows_that_unihub_db_had():
    assert CATALOG.is_file(), "backend/data/catalog.db is missing"
    rows = catalog_rows(CATALOG)
    assert {table: len(items) for table, items in rows.items()} == REAL_CATALOG
    assert digest(rows) == REAL_CATALOG_DIGEST


API_SCRIPT = """
def quick_quiz(field, duration):
    answers = {"program_duration": duration, "fields_of_interest": [field], "academic_level": "good",
               "budget_level": "medium", "location_preference": "romania", "language_preference": "either"}
    response = client.post("/api/submit/initial", json={
        "answers": [{"question_id": key, "answer": value} for key, value in answers.items()]})
    assert response.status_code == 200, response.text
    return response.json()

result = {}
for name, params in {"all": {}, "city": {"city": "Cluj-Napoca"}, "field": {"field": "business"}, "search": {"search": "tehnic"}}.items():
    body = client.get("/api/universities", params=params).json()
    for university in body["universities"]:
        university["program_fields"].sort()  # the order is not defined
    result["universities: " + name] = body
for field, duration in (("stem", "bachelor"), ("business", "master"), ("arts_humanities", "bachelor")):
    quick = quick_quiz(field, duration)
    headers = {"X-Quiz-Profile-Token": quick["profile_token"], "Accept-Language": "ro"}
    questions = client.get("/api/questions/extended", headers=headers).json()["questions"]
    answers = [{"question_id": q["id"], "answer": q["options"][0]} for q in questions if q.get("options")]
    full = client.post("/api/submit/extended", headers=headers, json={"answers": answers})
    assert full.status_code == 200, full.text
    result[field + ": quick quiz"] = quick["matches"]
    result[field + ": full quiz questions"] = questions
    matches = full.json()["matches"]
    for match in matches:  # the order in which the parts are added up is not defined
        match["match_score"] = round(match["match_score"], 6)
    result[field + ": full quiz"] = matches
"""
# Digests of the API's responses with unihub.db as the working database. Those of the full
# quiz were computed again from the weights and reasons in docs/decisions/0011, and later from
# its correction of the interest in courses (COURSE-RATING-1).
API_DIGESTS = {
    "universities: all": "6adf4472bc74155059cb9f038127f9cb71660edf7179d4159940b7699d66b984",
    "universities: city": "ac927afde8f0cde24b448bc2ae792a18442d797b9986f1e87939dd957c759c1b",
    "universities: field": "fe9c0085e1579a56d922a736bdc2fa3b294ff97eab2565db5b661acbd7dac68a",
    "universities: search": "43fc2b17689676753293cd1eeccee4ae0c22f92c58955574866b966c88b303de",
    "stem: quick quiz": "407043c212e333df5029f4cc10af572751550796c03f788e943410234bcf6286",
    "stem: full quiz questions": "82e8b3b0c84390b446418278a392bcb6b02eeea21d03087f1fda1d3f14e549e2",
    "stem: full quiz": "6587806bb14238647fc3f974771d423a1480022476ac87acf06c3963b63ae737",
    "business: quick quiz": "c012fc6456b1c3fca545eb442b6cf0b377069a6b2d0cc6afbb1f31120e4574eb",
    "business: full quiz questions": "6378ac83c16bf7eb18f51288fe5a7c3f7438b5b437433d39c00904b8df2ada22",
    "business: full quiz": "3e743c67db5f143fb8285b9c5ff989288b20557c251f4369ecf50d94f9585f06",
    "arts_humanities: quick quiz": "6cb36d67c6f143d2324f4d3925fd7cd1e269ae4727c57f76139192be0e397eeb",
    "arts_humanities: full quiz questions": "c583a0379ae3b1cf8d8f8e39e088c1010b8d645473069188d78eb382c4540bc5",
    "arts_humanities: full quiz": "46481e431e13273ea1d753b7f283972ef7b5fac91d6708a306ae754026fe570b",
}


@pytest.fixture(scope="module")
def real_catalog_responses(tmp_path_factory):
    assert CATALOG.is_file(), "backend/data/catalog.db is missing"
    copy = BackendCopy(tmp_path_factory.mktemp("real"))
    copy.catalog.write_bytes(CATALOG.read_bytes())
    return copy.start_ok(API_SCRIPT)


@pytest.mark.parametrize("response", API_DIGESTS)
def test_api_results_are_the_same_as_with_unihub_db(real_catalog_responses, response):
    assert digest(real_catalog_responses[response]) == API_DIGESTS[response]

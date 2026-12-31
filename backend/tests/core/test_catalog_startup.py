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
    FIRST_TABLES,
    NEW_CATALOG,
    OLD_CATALOG,
    STATE_TABLE,
    STUDENT_TABLES,
    BackendCopy,
    catalog_rows,
    detail,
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
    later = {STATE_TABLE, "llm_usage", "login_failures", "program_details", "exchange_rates"}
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
    "two values with one program and name": ("program_details", detail(30, "dorm", True)),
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


# --- The test catalog ---

# The invented catalog from before docs/decisions/0037, which does not change any more. Last:
# the program links in docs/decisions/0012, applied to a temporary copy of the catalog.
REAL_CATALOG = {"universities": 89, "programs": 37, "courses": 203, "admission_criteria": 0}
REAL_CATALOG_DIGEST = "0ad71985e2be02fc9d0bf9406ac228ecf3f368af781206153c830a648d8ffa5b"


def test_catalog_file_has_the_reviewed_rows():
    assert CATALOG.is_file(), "backend/tests/data/test_catalog.db is missing"
    rows = catalog_rows(CATALOG, FIRST_TABLES)  # program_details: tests/quiz_v2/test_program_data.py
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
# Digests of the API's responses, computed from a temporary copy of the catalog with the
# program links in docs/decisions/0012. Compared with the old links, only these differ: the
# programs listed for a university, quick quiz results derived from them, and the university
# named in course questions and full quiz matches. In the full quiz matches `tuition_annual`
# was then set to null (docs/decisions/0013); nothing else in them changes. Last, the scores and
# order of the full quiz matches were computed again from the earlier responses, for the course
# interest correction in docs/decisions/0011 (COURSE-RATING-1).
API_DIGESTS = {
    "universities: all": "69b24e8fc693ddf3ed541ca5fc9f5406ab4f701cfa30fe88e78a9b027ca49f78",
    "universities: city": "aaa09d4db08e0347bd57c2ef8662bf94ed8e8be73197faf46bc8707c87fe91db",
    "universities: field": "400f85ef2e8c146f03684ff5ba30ee4eb6a160c552b5e7bd942e2f5f7009f181",
    "universities: search": "562d7a60b2475fcfda7a24ae37d90344adf9e2100a7f99084611d3f6360d7bbe",
    "stem: quick quiz": "8aa9e2fd9dc91477d84f31191ad686dfc2075f6ebe7eb1d7ad328ffb694f8aa1",
    "stem: full quiz questions": "0dc1b44fc2e72612f2213274a9a0ec5c0c8e99baa75778c711a1e0d2c46f45c9",
    "stem: full quiz": "12cf6d7cb90b7d47d0424e7c6a2ce727d44a3c7f0df145d18b6adf5f58b13ca1",
    "business: quick quiz": "5bca7b6d0ab3dd7dfa1f38a3f96c277deb671f86d95bc2fc5d7601340c38f7ed",
    "business: full quiz questions": "d8a14c778187dc59cdfde4999561149a5364d17177a2669a1b1b593e2c4c63bd",
    "business: full quiz": "ee0ece77e209a474498e84ac214d1faba4ad844dcb5687bed017c06bdf85f705",
    "arts_humanities: quick quiz": "23558fda721da6375c2d6ca39d7437c0ad488464e6fb676c0f7cb1927ede4701",
    "arts_humanities: full quiz questions": "50fea15634352368647a64cd484c4a03d485d5adc3cfa773f85ee184e0d400de",
    "arts_humanities: full quiz": "d38a35bffe9d12541b400eebe9d4debcefae1b6f1ecd5f9d5546766080e79ab9",
}


@pytest.fixture(scope="module")
def real_catalog_responses(tmp_path_factory):
    assert CATALOG.is_file(), "backend/tests/data/test_catalog.db is missing"
    copy = BackendCopy(tmp_path_factory.mktemp("real"))
    copy.catalog.write_bytes(CATALOG.read_bytes())
    return copy.start_ok(API_SCRIPT)


@pytest.mark.parametrize("response", API_DIGESTS)
def test_api_results_match_the_reviewed_catalog(real_catalog_responses, response):
    body = real_catalog_responses[response]
    if response.startswith("universities: "):
        # `comparison` and `programs` were added later and are checked in full below, so the digest still proves that nothing else changed.
        body = {**body, "universities": [
            {key: value for key, value in university.items()
             if key not in ("comparison", "programs")} for university in body["universities"]]}
    assert digest(body) == API_DIGESTS[response]


def _comparison(row):
    """What docs/contracts.md ("Comparison page", "Universities") says for a university in the catalog."""
    values = {
        "city": row["city"] if (row["city"] or "").strip() else None,
        "ownership": row["type"] if row["type"] in ("public", "private") else None,
        "student_count": row["student_count"] or None,
        "founded_year": row["founded_year"] or None,
        "teaching_languages": None,
        "tuition_annual_eur": None,
    }
    return {
        "facts": {key: {"value": value, "status": "unknown" if value is None else "not_verified",
                        "source_url": None, "retrieved_at": None, "academic_year": None} for key, value in values.items()},
        "official_url": row["website"] if (row["website"] or "").startswith(("http://", "https://")) else None,
    }


@pytest.mark.parametrize("response", [name for name in API_DIGESTS if name.startswith("universities: ")])
def test_every_real_university_has_its_comparison_facts(real_catalog_responses, response):
    rows = {row["id"]: row for row in catalog_rows(CATALOG)["universities"]}
    universities = real_catalog_responses[response]["universities"]
    assert universities
    assert {u["id"]: u.get("comparison") for u in universities} == {u["id"]: _comparison(rows[u["id"]]) for u in universities}


@pytest.mark.parametrize("response", [name for name in API_DIGESTS if name.startswith("universities: ")])
def test_every_real_university_lists_its_programs(real_catalog_responses, response):
    """docs/decisions/0023-track-deadline.md: by name, then ID."""
    programs = sorted(catalog_rows(CATALOG)["programs"], key=lambda row: (row["name"], row["id"]))
    universities = real_catalog_responses[response]["universities"]
    assert universities
    assert any(university["programs"] for university in universities)
    for university in universities:
        assert university["programs"] == [
            {"id": row["id"], "name": row["name"], "application_deadlines": None} for row in programs if row["university_id"] == university["id"]], university["id"]


# The university is not part of a program's score, so repairing the links (0012) must not change
# these. They were computed with the old links, and again for the course interest correction in
# docs/decisions/0011, which gives the same values with the old and the new links.
SCORING_KEYS = ("program_id", "match_score", "match_type", "reasoning", "reasoning_translations")
SCORING_DIGESTS = {
    "stem": "465bf1d24ea7a2ec3d6bc2dc99d8e0e613e9005b7d93d21e13a7d725c985ddf7",
    "business": "d8373ea4c7b6f674cc115453a971247ebb7c3fdcce962959276be9cf1be9af20",
    "arts_humanities": "7e277c379a71071ed4d382c0a6edbd41c1aa3ac237c6547e915b3b28ab7f0eac",
}


@pytest.mark.parametrize("field", SCORING_DIGESTS)
def test_program_links_do_not_change_full_quiz_scores_or_order(real_catalog_responses, field):
    matches = real_catalog_responses[field + ": full quiz"]
    assert digest([{key: match[key] for key in SCORING_KEYS} for match in matches]) == SCORING_DIGESTS[field]

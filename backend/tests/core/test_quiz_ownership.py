"""Quiz results belong to the signed-in user (docs/decisions/0006-quiz-ownership.md).

The owner comes from the access token; a user_id in the body is ignored. Each test uses
its own temporary SQLite file. The TestClient is not used as a context manager, so the
app's startup init_db() never runs against another database.
"""
from datetime import datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from jose import jwt
from sqlalchemy import create_engine, func, select

from app.core import security
from app.db.database import (
    Base,
    ProgramDB,
    QuizResultDB,
    SavedQuizAttemptDB,
    SessionLocal,
    StudentProfileDB,
    UniversityDB,
    engine,
)
from app.main import app

SAVE = "/api/quiz/save-attempt"
SUBMIT = "/api/submit/initial"
UNIVERSITY = "Synthetic University"

ANSWERS = [
    {"question_id": "program_duration", "answer": "bachelor"},
    {"question_id": "fields_of_interest", "answer": ["stem"]},
    {"question_id": "location_preference", "answer": "romania"},
    {"question_id": "language_preference", "answer": "either"},
]
BODIES = {
    SAVE: {
        "quiz_type": "initial",
        "num_questions": 1,
        "main_match": UNIVERSITY,
        "score_percentage": 80,
        "matched_universities": [UNIVERSITY],
        "quiz_answers": {"program_duration": "bachelor"},
    },
    SUBMIT: {"answers": ANSWERS},
}


@pytest.fixture
def client(tmp_path):
    test_engine = create_engine(f"sqlite:///{tmp_path / 'ownership.db'}")
    Base.metadata.create_all(bind=test_engine)
    SessionLocal.configure(bind=test_engine)
    try:
        with SessionLocal() as db:
            db.add(
                UniversityDB(
                    name=UNIVERSITY, name_en=UNIVERSITY, city="Testville", country="Romania",
                    tuition_annual_eur=1000, tuition_eu=1000, english_programs=True, size="medium",
                    languages_offered=["English"],
                    programs=[
                        ProgramDB(
                            name="Synthetic Program", field="stem", degree_level="bachelor",
                            duration_years=3, language="English",
                        )
                    ],
                )
            )
            db.commit()
        yield TestClient(app, raise_server_exceptions=False)
    finally:
        SessionLocal.configure(bind=engine)
        test_engine.dispose()


def _create_account(username):
    with SessionLocal() as db:
        account = StudentProfileDB(
            username=username, email=f"{username}@example.com", password_hash="unused", name=username
        )
        db.add(account)
        db.commit()
        return account.id


def _delete_account(account_id):
    with SessionLocal() as db:
        db.delete(db.get(StudentProfileDB, account_id))
        db.commit()


@pytest.fixture
def owner(client):
    return _create_account("synthetic_owner")


@pytest.fixture
def other(client):
    return _create_account("synthetic_other")


def _token(user_id):
    return security.create_access_token({"user_id": user_id})


def _post(client, path, token=None, **extra):
    headers = {} if token is None else {"Authorization": f"Bearer {token}"}
    return client.post(path, json={**BODIES[path], **extra}, headers=headers)


def _row_counts():
    """Rows per table, so "nothing stored" covers every table."""
    with SessionLocal() as db:
        return {
            table.name: db.scalar(select(func.count()).select_from(table))
            for table in Base.metadata.sorted_tables
        }


def _owners(model):
    with SessionLocal() as db:
        return list(db.scalars(select(model.student_profile_id)))


def _assert_401(response, details=("Could not validate credentials",)):
    assert response.status_code == 401, (
        f"expected 401, got {response.status_code}: {response.text[:200]}"
    )
    assert response.json() in [{"detail": detail} for detail in details]
    assert response.headers["WWW-Authenticate"] == "Bearer"


def _assert_matches(response):
    assert response.status_code == 200, response.text
    assert [m["university_name"] for m in response.json()["matches"]] == [UNIVERSITY]


# --- No Authorization header ---


@pytest.mark.parametrize("names_an_account", [True, False], ids=["with-user-id", "without-user-id"])
def test_saving_without_a_token_is_rejected_and_stores_nothing(client, other, names_an_account):
    before = _row_counts()
    response = _post(client, SAVE, **({"user_id": other} if names_an_account else {}))
    _assert_401(response, ("Could not validate credentials", "Not authenticated"))
    assert _row_counts() == before


def test_anonymous_quiz_returns_matches_and_stores_no_account_result(client, other):
    _assert_matches(_post(client, SUBMIT))
    assert _owners(QuizResultDB) == []


@pytest.mark.parametrize("body_user_id", ["other", 999_999, "not-a-number"])
def test_anonymous_quiz_ignores_a_user_id_in_the_body(client, other, body_user_id):
    user_id = other if body_user_id == "other" else body_user_id
    _assert_matches(_post(client, SUBMIT, user_id=user_id))
    assert _owners(QuizResultDB) == []


# --- Valid access token ---


@pytest.mark.parametrize("path, model", [(SAVE, SavedQuizAttemptDB), (SUBMIT, QuizResultDB)])
def test_result_is_stored_for_the_tokens_user(client, owner, other, path, model):
    response = _post(client, path, _token(owner))
    assert response.status_code == 200, response.text
    assert _owners(model) == [owner]


@pytest.mark.parametrize("path, model", [(SAVE, SavedQuizAttemptDB), (SUBMIT, QuizResultDB)])
@pytest.mark.parametrize("body_user_id", ["other", 999_999, "not-a-number"])
def test_body_user_id_does_not_change_the_owner(client, owner, other, path, model, body_user_id):
    user_id = other if body_user_id == "other" else body_user_id
    response = _post(client, path, _token(owner), user_id=user_id)
    assert response.status_code == 200, response.text
    assert _owners(model) == [owner]


@pytest.mark.parametrize(
    "path, history, key",
    [(SAVE, "/api/quiz/attempts", "quiz_attempts"), (SUBMIT, "/api/quiz/results", "quiz_results")],
)
def test_only_the_tokens_user_sees_the_result_in_their_history(client, owner, other, path, history, key):
    _post(client, path, _token(owner), user_id=other)

    def entries(user_id):
        response = client.get(history, headers={"Authorization": f"Bearer {_token(user_id)}"})
        return response.json()[key]

    assert entries(other) == []
    assert [entry["matched_universities"] for entry in entries(owner)] == [[UNIVERSITY]]


def test_signed_in_quiz_returns_matches(client, owner):
    _assert_matches(_post(client, SUBMIT, _token(owner)))


# --- Invalid or expired token ---


def _invalid_token(kind, user_id):
    if kind == "expired":
        return security.create_access_token({"user_id": user_id}, expires_delta=timedelta(minutes=-5))
    if kind == "malformed":
        return "not-a-jwt"
    if kind == "no-user-id":
        return security.create_access_token({})
    claims = {"user_id": user_id, "type": "access", "exp": datetime.utcnow() + timedelta(minutes=5)}
    return jwt.encode(claims, "a-different-key", algorithm=security.ALGORITHM)


@pytest.mark.parametrize("path", [SAVE, SUBMIT])
@pytest.mark.parametrize("kind", ["expired", "malformed", "no-user-id", "wrong-signature"])
def test_invalid_token_is_rejected_and_stores_nothing(client, owner, path, kind):
    before = _row_counts()
    _assert_401(_post(client, path, _invalid_token(kind, owner), user_id=owner))
    assert _row_counts() == before


@pytest.mark.parametrize("path", [SAVE, SUBMIT])
def test_token_of_a_deleted_account_is_rejected_and_stores_nothing(client, owner, path):
    token = _token(owner)
    _delete_account(owner)
    before = _row_counts()
    _assert_401(_post(client, path, token, user_id=owner))
    assert _row_counts() == before


def test_deleted_accounts_token_stays_invalid_when_an_anonymous_quiz_reuses_its_id(client, owner):
    """Accounts and anonymous quiz profiles share a table, and SQLite reuses the highest id."""
    token = _token(owner)
    _delete_account(owner)
    assert _post(client, SUBMIT).json()["profile_id"] == owner, "precondition: the id is reused"
    before = _row_counts()
    _assert_401(_post(client, SAVE, token, user_id=owner))
    assert _row_counts() == before

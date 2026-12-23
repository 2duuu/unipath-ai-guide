"""The full quiz and feedback identify a quiz profile by a signed token.

Contract: docs/decisions/0007-quiz-profile-tokens.md. Each test uses its own temporary
SQLite file. The TestClient is not used as a context manager, so the app's startup
init_db() never runs against another database.
"""
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select

from app.core import security
from app.db.database import (
    Base,
    FeedbackDB,
    ProgramDB,
    SessionLocal,
    StudentProfileDB,
    UniversityDB,
    engine,
)
from app.main import app
from tests.core.quiz_profile_tokens import HEADER, profile_headers, signed_token

QUESTIONS, SUBMIT, FEEDBACK = "/api/questions/extended", "/api/submit/extended", "/api/feedback"
BODIES = {
    QUESTIONS: None,
    SUBMIT: {"answers": [{"question_id": "stem_focus", "answer": "computer_science"}]},
    FEEDBACK: {"rating": 5, "helpful": True, "comments": "Synthetic comment"},
}
REJECTED = {"detail": "This quiz session is invalid or has expired"}
NOT_FOUND = {"detail": "Profile not found"}

each_request = pytest.mark.parametrize("path", BODIES, ids=["questions", "full-quiz", "feedback"])


def _send(client, path, headers=None, body=None, params=None):
    method = "GET" if path == QUESTIONS else "POST"
    return client.request(method, path, headers=headers, params=params, json=BODIES[path] if body is None else body)


def _quick_quiz(client, field="stem", headers=None):
    answers = {
        "program_duration": "bachelor",
        "fields_of_interest": [field],
        "academic_level": "good",
        "location_preference": "romania",
        "language_preference": "english_only",
    }
    body = {"answers": [{"question_id": key, "answer": value} for key, value in answers.items()]}
    response = client.post("/api/submit/initial", json=body, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _add(row):
    with SessionLocal() as db:
        db.add(row)
        db.commit()
        return row.id


def _profile(field):
    return _add(StudentProfileDB(
        name="Anonymous", gpa=3.4, fields_of_interest=[field], program_duration="bachelor",
        language_preference="english_only", location_preference="romania",
    ))


def _delete_profile(profile_id):
    with SessionLocal() as db:
        db.delete(db.get(StudentProfileDB, profile_id))
        db.commit()


def _row_counts():
    """Rows per table, so "nothing stored" covers every table."""
    with SessionLocal() as db:
        return {
            table.name: db.scalar(select(func.count()).select_from(table))
            for table in Base.metadata.sorted_tables
        }


def _feedback_owners():
    with SessionLocal() as db:
        return list(db.scalars(select(FeedbackDB.student_profile_id)))


@pytest.fixture
def client(tmp_path):
    test_engine = create_engine(f"sqlite:///{tmp_path / 'profiles.db'}")
    Base.metadata.create_all(bind=test_engine)
    SessionLocal.configure(bind=test_engine)
    try:
        for field in ("stem", "business"):
            name = f"Synthetic {field}"
            _add(UniversityDB(
                name=name, name_en=name, city="Testville", country="Romania", size="medium",
                tuition_annual_eur=1000, tuition_eu=1000, avg_gpa=3.4, languages_offered=["English"],
                programs=[ProgramDB(
                    name=f"{name} program", field=field, degree_level="bachelor", duration_years=3,
                    language="English", tuition_annual_eur=1000, avg_gpa=3.4, strength_rating=8,
                )],
            ))
        yield TestClient(app, raise_server_exceptions=False)
    finally:
        SessionLocal.configure(bind=engine)
        test_engine.dispose()


@pytest.fixture
def profile(client):
    return _profile("stem")


@pytest.fixture
def other_profile(client):
    return _profile("business")


@pytest.fixture
def account(client):
    return _add(StudentProfileDB(
        username="synthetic_owner", email="owner@example.com", password_hash="unused",
        name="Synthetic", fields_of_interest=["stem"], package_tier="decision_clarity",
    ))


# --- The token is issued by the quick quiz ---


@pytest.mark.parametrize("signed_in", [False, True], ids=["anonymous", "signed-in"])
def test_quick_quiz_returns_a_token_for_its_own_profile(client, account, signed_in):
    access_token = security.create_access_token({"user_id": account})
    result = _quick_quiz(client, headers={"Authorization": f"Bearer {access_token}"} if signed_in else None)

    claims = jwt.decode(result["profile_token"], security.SECRET_KEY, algorithms=[security.ALGORITHM])
    assert claims["type"] == "quiz_profile"
    assert claims["profile_id"] == result["profile_id"] != account
    assert "user_id" not in claims
    lifetime = datetime.fromtimestamp(claims["exp"], timezone.utc) - datetime.now(timezone.utc)
    assert timedelta(hours=23, minutes=59) < lifetime <= timedelta(hours=24)


def test_anonymous_student_completes_the_full_quiz_with_only_the_token(client):
    quick = _quick_quiz(client)
    headers = {HEADER: quick["profile_token"]}

    questions = _send(client, QUESTIONS, headers)
    assert questions.status_code == 200, questions.text
    question = next(q for q in questions.json()["questions"] if q.get("options"))

    answers = [{"question_id": question["id"], "answer": question["options"][0]}]
    full = _send(client, SUBMIT, headers, body={"answers": answers})
    assert full.status_code == 200, full.text
    assert full.json()["profile_id"] == quick["profile_id"]
    assert [m["program_name"] for m in full.json()["matches"]] == ["Synthetic stem program"]

    assert _send(client, FEEDBACK, headers).status_code == 200
    assert _feedback_owners() == [quick["profile_id"]]


# --- Rejected tokens: always the same 403, and nothing is stored ---


def _rejected_headers(kind, profile_id):
    """Every token names an existing profile and is wrong only in the way its name says."""
    claims = {"type": "quiz_profile", "profile_id": profile_id}
    both_ids = {"profile_id": profile_id, "user_id": profile_id}
    valid = signed_token(claims)
    tomorrow = datetime.now(timezone.utc) + timedelta(hours=24)
    if kind == "missing":
        return {}
    if kind == "sent as a Bearer token":
        return {"Authorization": f"Bearer {valid}"}
    return {HEADER: {
        "empty": lambda: "",
        "malformed": lambda: "not-a-jwt",
        "plain profile ID": lambda: str(profile_id),
        "expired": lambda: signed_token(claims, expires_in=timedelta(minutes=-5)),
        "wrong signature": lambda: signed_token(claims, key="a-different-key"),
        "unsigned (alg none)": lambda: jwt.encode({**claims, "exp": tomorrow}, None, algorithm="none"),
        "no expiry": lambda: jwt.encode(claims, security.SECRET_KEY, algorithm=security.ALGORITHM),
        "signature removed": lambda: valid.rsplit(".", 1)[0] + ".",
        "no type": lambda: signed_token({"profile_id": profile_id}),
        "unknown type": lambda: signed_token({**claims, "type": "synthetic"}),
        "no profile_id": lambda: signed_token({"type": "quiz_profile"}),
        "access token": lambda: security.create_access_token(both_ids),
        "refresh token": lambda: security.create_refresh_token(both_ids),
        "password reset token": lambda: signed_token({**both_ids, "type": "reset", "email": "s@example.com"}),
    }[kind]()}


@each_request
@pytest.mark.parametrize("kind", [
    "missing", "sent as a Bearer token", "empty", "malformed", "plain profile ID", "expired", "wrong signature",
    "unsigned (alg none)", "no expiry", "signature removed", "no type", "unknown type", "no profile_id", "access token", "refresh token",
    "password reset token",
])
def test_unusable_token_is_rejected_and_stores_nothing(client, profile, path, kind):
    before = _row_counts()
    # A valid profile_id in the query and body must not help.
    response = _send(
        client, path, _rejected_headers(kind, profile),
        body={**(BODIES[path] or {}), "profile_id": profile}, params={"profile_id": profile},
    )
    assert (response.status_code, response.json()) == (403, REJECTED)
    assert _row_counts() == before


@each_request
def test_token_in_the_url_is_not_accepted(client, profile, path):
    token = profile_headers(profile)[HEADER]
    params = {"profile_id": profile, "profile_token": token, "token": token, HEADER: token}
    response = _send(client, path, params=params)
    assert (response.status_code, response.json()) == (403, REJECTED)


@pytest.mark.parametrize("path", [SUBMIT, FEEDBACK])
def test_the_token_is_checked_before_the_body(client, path):
    response = _send(client, path, body={"answers": "not a list", "rating": "not a number"})
    assert (response.status_code, response.json()) == (403, REJECTED)


# --- The profile always comes from the token ---


@pytest.mark.parametrize("named", ["other", 999_999, "not-a-number"])
def test_profile_id_in_the_request_is_ignored(client, profile, other_profile, named):
    named = other_profile if named == "other" else named
    headers = profile_headers(profile)

    plain = _send(client, QUESTIONS, headers)
    assert plain.status_code == 200, plain.text
    assert plain.json() != _send(client, QUESTIONS, profile_headers(other_profile)).json(), (
        "precondition: the profiles get different questions"
    )
    assert _send(client, QUESTIONS, headers, params={"profile_id": named}).json() == plain.json()

    full = _send(client, SUBMIT, headers, {**BODIES[SUBMIT], "profile_id": named}, {"profile_id": named})
    assert full.status_code == 200, full.text
    assert full.json()["profile_id"] == profile
    assert [m["program_name"] for m in full.json()["matches"]] == ["Synthetic stem program"]

    sent = _send(client, FEEDBACK, headers, {**BODIES[FEEDBACK], "profile_id": named}, {"profile_id": named})
    assert sent.status_code == 200, sent.text
    assert _feedback_owners() == [profile]


@each_request
def test_token_of_a_deleted_profile_is_not_found(client, profile, path):
    headers = profile_headers(profile)
    _delete_profile(profile)
    before = _row_counts()
    response = _send(client, path, headers)
    assert (response.status_code, response.json()) == (404, NOT_FOUND)
    assert _row_counts() == before


@pytest.mark.parametrize("path, body", [
    (SUBMIT, {}),
    (SUBMIT, {"answers": "not a list"}),
    (FEEDBACK, {}),
    (FEEDBACK, {"rating": 6, "helpful": True}),
])
def test_deleted_profile_is_reported_before_an_invalid_body(client, profile, path, body):
    headers = profile_headers(profile)
    _delete_profile(profile)
    before = _row_counts()
    response = _send(client, path, headers, body=body)
    assert (response.status_code, response.json()) == (404, NOT_FOUND)
    assert _row_counts() == before


@each_request
def test_token_never_reaches_an_account(client, profile, path):
    """An account can get the ID of a deleted quiz profile, because they share a table."""
    headers = profile_headers(profile)
    _delete_profile(profile)
    account = _add(StudentProfileDB(id=profile, username="synthetic_new", fields_of_interest=["stem"]))
    assert account == profile
    before = _row_counts()
    response = _send(client, path, headers)
    assert (response.status_code, response.json()) == (404, NOT_FOUND)
    assert _row_counts() == before


# --- Other validation still applies ---


@pytest.mark.parametrize("path, body", [
    (SUBMIT, {}),
    (SUBMIT, {"answers": "not a list"}),
    (FEEDBACK, {}),
    (FEEDBACK, {"rating": 5}),
    (FEEDBACK, {"rating": "not a number", "helpful": True}),
])
def test_invalid_body_with_a_valid_token_is_422(client, profile, path, body):
    before = _row_counts()
    response = _send(client, path, profile_headers(profile), body=body)
    assert response.status_code == 422
    # The missing profile_id must not be one of the reasons.
    assert "profile_id" not in response.text
    assert _row_counts() == before


@pytest.mark.parametrize("rating", [0, 6])
def test_rating_out_of_range_is_still_400(client, profile, rating):
    response = _send(client, FEEDBACK, profile_headers(profile), body={"rating": rating, "helpful": True})
    assert (response.status_code, response.json()) == (400, {"detail": "Rating must be between 1 and 5"})
    assert _feedback_owners() == []


# --- Quiz profile tokens are not access tokens ---


@pytest.mark.parametrize("method, path, body", [
    ("GET", "/api/auth/me", None),
    ("GET", "/api/quiz/results", None),
    ("GET", "/api/user/package-info", None),
    ("POST", "/api/submit/initial", {"answers": []}),
    ("POST", "/api/llm/explain-results", {"quiz_result_id": 1}),
])
def test_quiz_profile_token_is_not_an_access_token(client, account, method, path, body):
    """Even one that names an account and also carries a user_id."""
    token = signed_token({"type": "quiz_profile", "profile_id": account, "user_id": account})
    before = _row_counts()
    response = client.request(method, path, json=body, headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 401
    assert _row_counts() == before


def test_browsers_on_another_origin_may_send_the_header(client):
    response = client.options(QUESTIONS, headers={
        "Origin": "http://localhost:5173",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": HEADER,
    })
    assert response.status_code == 200
    assert HEADER.lower() in response.headers["access-control-allow-headers"].lower()

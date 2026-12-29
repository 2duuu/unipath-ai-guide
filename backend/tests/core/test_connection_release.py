"""Every API request gives its database connections back before the response is complete.

A leaked connection normally comes back whenever Python's garbage collector runs, so a
leak would show up only sometimes. These tests keep a reference to every connection that
is checked out: only an explicit release can return it, and each leak fails every time.

The database is a temporary file with a small, real QueuePool. An in-memory database
with a StaticPool shares one connection and would hide the leak.
"""
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event
from sqlalchemy.pool import QueuePool

from app.core.security import create_access_token, hash_password
from app.db.database import (
    Base,
    CourseDB,
    ProgramDB,
    QuizResultDB,
    SessionLocal,
    StudentProfileDB,
    UniversityDB,
    engine,
)
from app.llm.config import LLMSettings, get_llm_settings
from app.main import app
from app.matching.refined_engine import RefinedMatchingEngine
from tests.core.quiz_profile_tokens import profile_headers

POOL_SIZE = 3
PASSWORD = "synthetic-password-1"
STEM_UNI, MIXED_UNI, COSTLY_UNI = "Synthetic STEM", "Synthetic Mixed", "Synthetic Costly"

QUICK_QUIZ = {
    "answers": [
        {"question_id": "program_duration", "answer": "bachelor"},
        {"question_id": "fields_of_interest", "answer": ["stem"]},
        {"question_id": "academic_level", "answer": "good"},
        {"question_id": "budget_level", "answer": "low"},
        {"question_id": "location_preference", "answer": "romania"},
        {"question_id": "language_preference", "answer": "english_only"},
    ]
}
FULL_QUIZ_ANSWERS = [{"question_id": "stem_focus", "answer": "computer_science"}]
ATTEMPT = {
    "quiz_type": "initial",
    "num_questions": 1,
    "main_match": STEM_UNI,
    "score_percentage": 80,
    "matched_universities": [STEM_UNI],
    "quiz_answers": {"program_duration": "bachelor"},
}


def _university(name, field, tuition, avg_gpa):
    return UniversityDB(
        name=name, name_en=name, city="Testville", country="Romania", size="medium",
        tuition_annual_eur=tuition, tuition_eu=tuition, avg_gpa=avg_gpa,
        english_programs=True, languages_offered=["English"],
        programs=[
            ProgramDB(
                name=f"{name} Program", field=field, degree_level="bachelor", duration_years=3,
                language="English", tuition_annual_eur=tuition, avg_gpa=avg_gpa, strength_rating=8,
                courses=[CourseDB(name=f"{name} Course {n}") for n in (1, 2, 3)],
            )
        ],
    )


class Api:
    """The app on its own database, recording connections still held as a response ends."""

    def __init__(self, pool):
        self.pool = pool
        self.held = []
        self.client = TestClient(self._watched_app, raise_server_exceptions=False)
        with SessionLocal() as db:
            db.add_all([
                _university(COSTLY_UNI, "stem", 9000, 3.9),
                _university(MIXED_UNI, "business", 1500, 3.4),
                _university(STEM_UNI, "stem", 1000, 3.4),
            ])
            account = StudentProfileDB(
                username="synthetic_owner", email="owner@example.com", name="Synthetic",
                password_hash=hash_password(PASSWORD), package_tier="decision_clarity",
                is_verified=False,
            )
            db.add(account)
            profile = StudentProfileDB(
                name="Anonymous", gpa=3.4, fields_of_interest=["stem"], program_duration="bachelor",
                language_preference="english_only", location_preference="romania",
            )
            db.add(profile)
            db.flush()
            result = QuizResultDB(
                student_profile_id=account.id, quiz_type="initial",
                matched_universities=[STEM_UNI, MIXED_UNI],
                quiz_answers={"fields_of_interest": ["stem"]},
            )
            db.add(result)
            db.commit()
            self.profile_id, self.result_id = profile.id, result.id
            self.auth = {"Authorization": f"Bearer {create_access_token({'user_id': account.id})}"}

    async def _watched_app(self, scope, receive, send):
        async def watched_send(message):
            if message["type"] == "http.response.body" and not message.get("more_body"):
                self.held.append(self.pool.checkedout())
            await send(message)

        await app(scope, receive, watched_send)

    def request(self, method, path, signed_in=False, **kwargs):
        headers = {**(self.auth if signed_in else {}), **kwargs.pop("headers", {})}
        return self.client.request(method, path, headers=headers, **kwargs)

    def quick_quiz(self, signed_in=False):
        return self.request("POST", "/api/submit/initial", signed_in, json=QUICK_QUIZ)

    def full_quiz_questions(self):
        return self.request("GET", "/api/questions/extended", headers=profile_headers(self.profile_id))

    def full_quiz(self):
        headers = profile_headers(self.profile_id)
        return self.request("POST", "/api/submit/extended", headers=headers, json={"answers": FULL_QUIZ_ANSWERS})

    def feedback(self):
        headers = profile_headers(self.profile_id)
        return self.request("POST", "/api/feedback", headers=headers, json={"rating": 5, "helpful": True})

    def explain(self):
        body = {"quiz_result_id": self.result_id}
        return self.request("POST", "/api/llm/explain-results", signed_in=True, json=body)

    def assert_nothing_held(self):
        assert self.held, "no response was recorded"
        assert set(self.held) == {0}, f"connections still held as each response ended: {self.held}"
        assert self.pool.checkedout() == 0


@pytest.fixture
def api(tmp_path):
    test_engine = create_engine(
        f"sqlite:///{tmp_path / 'connections.db'}",
        poolclass=QueuePool, pool_size=POOL_SIZE, max_overflow=0, pool_timeout=0.1,
    )
    checked_out = []

    @event.listens_for(test_engine, "checkout")
    def keep_alive(_dbapi_connection, _record, connection):
        checked_out.append(connection)

    Base.metadata.create_all(bind=test_engine)
    SessionLocal.configure(bind=test_engine)
    app.dependency_overrides[get_llm_settings] = lambda: LLMSettings()  # disabled: no provider calls
    try:
        api = Api(test_engine.pool)
        assert test_engine.pool.checkedout() == 0, "the fixture itself holds a connection"
        yield api
        assert checked_out, "the test never used the temporary database"
    finally:
        app.dependency_overrides.pop(get_llm_settings, None)
        SessionLocal.configure(bind=engine)
        checked_out.clear()
        test_engine.dispose()


# --- 1. Successful requests ---

SUCCESSFUL_REQUESTS = {
    "quick-quiz-anonymous": lambda api: api.quick_quiz(),
    "quick-quiz-signed-in": lambda api: api.quick_quiz(signed_in=True),
    "full-quiz-questions": lambda api: api.full_quiz_questions(),
    "full-quiz": lambda api: api.full_quiz(),
    "explain-results": lambda api: api.explain(),
    "register": lambda api: api.request("POST", "/api/auth/register", json={
        "username": "synthetic_new", "email": "new@example.com", "password": PASSWORD,
    }),
    "login": lambda api: api.request("POST", "/api/auth/login", json={
        "username": "synthetic_owner", "password": PASSWORD,
    }),
    "current-user": lambda api: api.request("GET", "/api/auth/me", signed_in=True),
    "quiz-results": lambda api: api.request("GET", "/api/quiz/results", signed_in=True),
    "quiz-attempts": lambda api: api.request("GET", "/api/quiz/attempts", signed_in=True),
    "save-attempt": lambda api: api.request("POST", "/api/quiz/save-attempt", signed_in=True, json=ATTEMPT),
    "feedback": lambda api: api.feedback(),
    "universities": lambda api: api.request("GET", "/api/universities?field=stem&search=Synthetic"),
    "stats": lambda api: api.request("GET", "/api/stats"),
    "package-info": lambda api: api.request("GET", "/api/user/package-info", signed_in=True),
    "invoices": lambda api: api.request("GET", "/api/user/invoices", signed_in=True),
    "claim-package": lambda api: api.request("POST", "/api/user/claim-package", signed_in=True, json={
        "package_tier": "application_prep",
    }),
}


@pytest.mark.parametrize("send", SUCCESSFUL_REQUESTS.values(), ids=SUCCESSFUL_REQUESTS.keys())
def test_successful_request_releases_its_connections(api, send):
    response = send(api)
    assert response.status_code == 200, response.text
    api.assert_nothing_held()


# --- 2. Requests that fail partway ---


def _fail(*_args, **_kwargs):
    raise RuntimeError("synthetic failure")


@pytest.mark.parametrize("failing_function", [
    "app.matching.engine.MatchingEngine.calculate_match_score",
    "app.api.routes.quiz.save_profile_to_db",
], ids=["during-matching", "after-matching"])
def test_failed_quick_quiz_releases_its_connections(api, monkeypatch, failing_function):
    monkeypatch.setattr(failing_function, _fail)
    assert api.quick_quiz(signed_in=True).status_code == 500
    api.assert_nothing_held()


def test_failed_full_quiz_releases_its_connections(api, monkeypatch):
    monkeypatch.setattr(RefinedMatchingEngine, "calculate_program_score", _fail)
    assert api.full_quiz().status_code == 500
    api.assert_nothing_held()


def test_failed_course_questions_release_their_connections(api, monkeypatch):
    """By this point both the matcher and the interview have used the database."""
    monkeypatch.setattr("app.quiz.extended.course_interest_question", _fail)
    assert api.full_quiz_questions().status_code == 500
    api.assert_nothing_held()


def test_course_questions_without_matches_release_their_connections(api, monkeypatch):
    """A matching failure here is not an error: the course questions are left out."""
    monkeypatch.setattr(RefinedMatchingEngine, "calculate_program_score", _fail)
    assert api.full_quiz_questions().status_code == 200
    api.assert_nothing_held()


def test_failed_explanation_releases_its_connections(api, monkeypatch):
    monkeypatch.setattr("app.llm.evidence.score_components", _fail)
    assert api.explain().status_code == 500
    api.assert_nothing_held()


def test_unknown_full_quiz_profile_releases_its_connections(api):
    api.profile_id = 999_999
    assert api.full_quiz_questions().status_code == 404
    assert api.full_quiz().status_code == 404
    assert api.feedback().status_code == 404
    api.assert_nothing_held()


# --- 3. More requests than the pool can hold ---


@pytest.mark.parametrize("send", [Api.quick_quiz, Api.full_quiz_questions, Api.full_quiz])
def test_more_requests_than_the_pool_holds_all_succeed(api, send):
    assert [send(api).status_code for _ in range(POOL_SIZE + 2)] == [200] * (POOL_SIZE + 2)


# --- 4. Results are unchanged (values recorded before the fix) ---


def test_quick_quiz_matches_are_unchanged(api):
    matches = api.quick_quiz().json()["matches"]
    assert [m["university_name"] for m in matches] == [STEM_UNI, MIXED_UNI, COSTLY_UNI]
    assert [m["match_score"] for m in matches] == pytest.approx([90, 60, 57])


def test_full_quiz_matches_are_unchanged(api):
    matches = api.full_quiz().json()["matches"]
    assert [m["program_name"] for m in matches] == [f"{STEM_UNI} Program", f"{COSTLY_UNI} Program"]
    # Weights of docs/decisions/0011. Only the grades differ: 0.85 and 0.35 of their 18 points.
    assert [m["match_score"] for m in matches] == pytest.approx([63.3, 54.3])


def test_course_questions_are_unchanged(api):
    """Two courses from each of the best matching programs, best program first."""
    questions = api.full_quiz_questions().json()["questions"]
    courses = [q["question"].split('"')[1] for q in questions if q["id"].startswith("course_interest_")]
    assert courses == [f"{uni} Course {n}" for uni in (STEM_UNI, COSTLY_UNI) for n in (1, 2)]

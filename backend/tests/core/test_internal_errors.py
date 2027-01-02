"""Unexpected errors are hidden from clients and logged without personal data
(docs/decisions/0009-login-limits-and-errors.md).

Failures are injected at the SQL statements an endpoint sends, so the tests do not depend
on how the code is organized. `ObservedApp` sees exceptions that would reach the server,
which logs them with a traceback.
"""
import os
import re
import socket
import sqlite3
import subprocess
import sys
import time
from pathlib import Path

import httpx
import pytest
from passlib.context import CryptContext

from app.core import security
from app.db.database import (
    CourseDB,
    ProgramDB,
    QuizResultDB,
    SavedQuizAttemptDB,
    SessionLocal,
    StudentProfileDB,
    UniversityDB,
)
from app.llm.config import LLMSettings, get_llm_settings
from app.main import app
from app.quiz.initial import InterviewSystem
from tests.core.quiz_profile_tokens import profile_headers
from tests.core.synthetic_backend import ObservedApp, temporary_database
from tests.core.test_cost_estimates import content as cost_content

SECRET = "synthetic_secret_7c41"
HIDDEN = {"detail": "Something went wrong. Please try again."}
ORIGIN = {"Origin": "http://localhost:3000"}
ACCOUNT_ID, PROFILE_ID, RESULT_ID, APPLICANT_ID = 987654321, 876543219, 765432198, 654321987
USERNAME, PASSWORD = "synthetic_owner", "synthetic-password-1"

QUICK_ANSWERS = [
    {"question_id": "program_duration", "answer": "bachelor"},
    {"question_id": "fields_of_interest", "answer": ["stem"]},
    {"question_id": "budget_level", "answer": "low"},
    {"question_id": "location_preference", "answer": "romania"},
]
FULL_ANSWERS = [{"question_id": "stem_focus", "answer": "computer_science"}]
ATTEMPT = {
    "quiz_type": "initial", "num_questions": 1, "main_match": SECRET, "score_percentage": 80,
    "matched_universities": [SECRET], "quiz_answers": {"program_duration": SECRET},
}
UPGRADE = {
    "new_package_tier": "application_prep", "score_percentage": 80,
    "matched_universities": [], "quiz_answers": {},
}

APPLICATION = {"program_name": SECRET, "university_name": SECRET}
OWN_DATE = {
    "application_id": 1, "title": SECRET, "date": "2027-03-01", "time": "09:30", "time_zone": "Europe/Bucharest",
    "note": SECRET,
}
OWN_DOCUMENT = {"name": SECRET, "status": "ready", "due_date": "2027-03-01", "note": SECRET}

CV_PART = {"title": SECRET, "place": "", "start": "", "end": "", "details": SECRET}
LETTER_PART = {"answers": [{"about": "part", "question": SECRET, "answer": SECRET}], "text": SECRET, "draft": None}
LETTER_PARTS = "opening|field|experiences|program|next|details"
RECOMMENDATION_PART = {"text": SECRET}
RECOMMENDATION_PARTS = "teacher|facts|request|draft"
ESTIMATE = cost_content(university=SECRET)

# The applicant's package includes applications and the training; they have application 1, with date 1, document 1, a letter and a request,
# application 2 without anything, a CV, and estimate 1.
# The free account has no package, so its comparisons are counted.
SIGNED_IN, QUIZ, APPLICANT, FREE = "signed-in", "quiz-profile", "applicant", "free"
FREE_ID = 918_273
# Name: method, path, who sends it, body
ENDPOINTS = {
    "stats": ("GET", "/api/stats", None, None),
    "register": ("POST", "/api/auth/register", None,
                 {"username": SECRET, "email": f"{SECRET}@example.com", "password": PASSWORD}),
    "login": ("POST", "/api/auth/login", None, {"username": USERNAME, "password": PASSWORD}),
    "login-wrong-password": ("POST", "/api/auth/login", None, {"username": USERNAME, "password": SECRET}),
    "me": ("GET", "/api/auth/me", SIGNED_IN, None),
    "quiz-results": ("GET", "/api/quiz/results", SIGNED_IN, None),
    "quiz-attempts": ("GET", "/api/quiz/attempts", SIGNED_IN, None),
    "save-attempt": ("POST", "/api/quiz/save-attempt", SIGNED_IN, ATTEMPT),
    "quick-quiz": ("POST", "/api/submit/initial", None, {"answers": QUICK_ANSWERS}),
    "quick-quiz-signed-in": ("POST", "/api/submit/initial", SIGNED_IN, {"answers": QUICK_ANSWERS}),
    "full-quiz-questions": ("GET", "/api/questions/extended", QUIZ, None),
    "full-quiz": ("POST", "/api/submit/extended", QUIZ, {"answers": FULL_ANSWERS}),
    "feedback": ("POST", "/api/feedback", QUIZ, {"rating": 5, "helpful": True, "comments": SECRET}),
    "universities": ("GET", f"/api/universities?search={SECRET}", None, None),
    "claim-package": ("POST", "/api/user/claim-package", SIGNED_IN, {"package_tier": "application_prep"}),
    "invoices": ("GET", "/api/user/invoices", SIGNED_IN, None),
    "upgrade-package": ("POST", "/api/user/upgrade-package", SIGNED_IN, UPGRADE),
    "package-info": ("GET", "/api/user/package-info", SIGNED_IN, None),
    "explain-results": ("POST", "/api/llm/explain-results", SIGNED_IN, {"quiz_result_id": RESULT_ID}),
    "comparison-export": ("POST", "/api/exports/comparison", SIGNED_IN,
                          {"format": "pdf", "snapshot": SECRET, "program_ids": [1]}),
    "save-latest-results": ("PUT", "/api/quiz/latest-results", SIGNED_IN, {"snapshot": security.create_results_snapshot(
        {"schema_version": "1", "scoring_version": "full-quiz-2", "programs": []})}),
    "latest-results": ("GET", "/api/quiz/latest-results", SIGNED_IN, None),
    "delete-latest-results": ("DELETE", "/api/quiz/latest-results", SIGNED_IN, None),
    # The account has both copies of one quick quiz, so each request deletes two rows.
    "delete-attempt": ("DELETE", f"/api/quiz/attempts/{RESULT_ID}", SIGNED_IN, None),
    "delete-result": ("DELETE", f"/api/quiz/results/{RESULT_ID}", SIGNED_IN, None),
    "applications": ("GET", "/api/applications", APPLICANT, None),
    "add-application": ("POST", "/api/applications", APPLICANT, APPLICATION),
    "add-catalog-application": ("POST", "/api/applications", APPLICANT, {"program_id": 1}),
    "change-application": ("PUT", "/api/applications/1", APPLICANT, {**APPLICATION, "program_name": f"{SECRET} new"}),
    "delete-application": ("DELETE", "/api/applications/1", APPLICANT, None),
    "add-date": ("POST", "/api/application-dates", APPLICANT, OWN_DATE),
    "change-date": ("PUT", "/api/application-dates/1", APPLICANT, {**OWN_DATE, "note": None, "done": True}),
    "delete-date": ("DELETE", "/api/application-dates/1", APPLICANT, None),
    "add-documents": ("POST", "/api/application-documents", APPLICANT,
                      {"application_id": 1, "documents": [{"kind": "cv"}, {"name": SECRET}], "due_date": "2027-03-01"}),
    "change-document": ("PUT", "/api/application-documents/1", APPLICANT, OWN_DOCUMENT),
    "delete-document": ("DELETE", "/api/application-documents/1", APPLICANT, None),
    "change-reminders": ("PUT", "/api/application-settings", APPLICANT, {"reminder_days": 3}),  # the account has 7
    "training": ("GET", "/api/training", APPLICANT, None),
    "save-cv-part": ("PUT", "/api/training/cv/projects", APPLICANT, {"content": [CV_PART], "revision": None}),
    "delete-cv": ("DELETE", "/api/training/cv", APPLICANT, None),
    "rephrase": ("POST", "/api/training/rephrase", APPLICANT,
                 {"section": "projects", "title": SECRET, "text": SECRET, "language": "en", "answers": []}),
    "interview": ("POST", "/api/training/interview", APPLICANT,
                  {"section": "projects", "title": SECRET, "text": SECRET, "language": "en", "ask_in": "en", "answers": [], "write": False}),
    "save-letter-part": ("PUT", "/api/training/letters/2/field", APPLICANT, {"content": LETTER_PART, "revision": None}),
    "copy-letter": ("POST", "/api/training/letters/2/copy", APPLICANT, {"from": 1}),
    "letter-interview": ("POST", "/api/training/letters/1/interview", APPLICANT,
                         {"section": "field", "language": "en", "ask_in": "en", "answers": LETTER_PART["answers"], "write": True}),
    "letter-history": ("GET", "/api/training/letters/1/history", APPLICANT, None),
    "delete-letter-history": ("DELETE", "/api/training/letters/1/history", APPLICANT, None),
    "delete-letter": ("DELETE", "/api/training/letters/1", APPLICANT, None),
    "save-recommendation-part": ("PUT", "/api/training/recommendations/2/request", APPLICANT, {"content": RECOMMENDATION_PART, "revision": None}),
    "delete-recommendation": ("DELETE", "/api/training/recommendations/1", APPLICANT, None),
    "comparisons": ("GET", "/api/comparisons", FREE, None),
    "compare": ("POST", "/api/comparisons", FREE, {"program_ids": [1, 2]}),
    "costs": ("GET", "/api/costs", APPLICANT, None),
    "exchange-rates": ("GET", "/api/costs/rates", APPLICANT, None),
    "add-estimate": ("POST", "/api/costs/estimates", APPLICANT, {"content": ESTIMATE}),
    "change-estimate": ("PUT", "/api/costs/estimates/1", APPLICANT, {"content": {**ESTIMATE, "program": SECRET}}),  # `send` adds the revision
    "delete-estimate": ("DELETE", "/api/costs/estimates/1", APPLICANT, None),
    "delete-estimates": ("DELETE", "/api/costs/estimates", APPLICANT, None),
    "export-estimate": ("POST", "/api/costs/exports", APPLICANT, {"format": "pdf", "key": "synthetic-key-1"}),
}
every_endpoint = pytest.mark.parametrize("name", ENDPOINTS)


def _shape(path):
    """The same for a path with an ID and for its template, whatever the parameter is called."""
    known = rf"\{{[^}}]*\}}|/\d+(?=/|$)|(?<=/training/cv)/[a-z]+$|(?<=\d)/(?:{LETTER_PARTS}|{RECOMMENDATION_PARTS})$"
    return re.sub(known, lambda match: "/*" if match[0][0] == "/" else "*", path.split("?")[0])


def _template(path):
    """The path as the app declares it, which is what the log may name."""
    return next((known for known in app.openapi()["paths"] if _shape(known) == _shape(path)), f"no route for {_shape(path)}")


class SyntheticFailure(Exception):
    pass


def _fail(*_args, **_kwargs):
    raise SyntheticFailure(f"{SECRET} for account {ACCOUNT_ID}")


class Site:
    def __init__(self, database, caplog):
        self.database, self.caplog = database, caplog
        self.app = ObservedApp(database)
        self.client = self.app.client()
        self.headers = {
            None: {},
            SIGNED_IN: {"Authorization": f"Bearer {security.create_access_token({'user_id': ACCOUNT_ID})}"},
            QUIZ: profile_headers(PROFILE_ID),
            APPLICANT: {"Authorization": f"Bearer {security.create_access_token({'user_id': APPLICANT_ID})}"},
            FREE: {"Authorization": f"Bearer {security.create_access_token({'user_id': FREE_ID})}"},
        }
        with SessionLocal() as db:
            db.add_all([
                UniversityDB(
                    name="Synthetic STEM", name_en="Synthetic STEM", city="Testville", country="Romania",
                    size="medium", tuition_annual_eur=1000, tuition_eu=1000, avg_gpa=3.4,
                    english_programs=True, languages_offered=["English"],
                    programs=[ProgramDB(
                        name="Synthetic Program", field="stem", degree_level="bachelor", duration_years=3,
                        language="English", tuition_annual_eur=1000, avg_gpa=3.4, strength_rating=8,
                        courses=[CourseDB(name="Synthetic Course")],
                    )],
                ),
                StudentProfileDB(
                    id=ACCOUNT_ID, username=USERNAME, email="owner@example.com", name="Synthetic",
                    password_hash=security.hash_password(PASSWORD), is_verified=False,
                    package_tier="application_prep",
                ),
                StudentProfileDB(
                    id=APPLICANT_ID, username="synthetic_applicant", email="applicant@example.com",
                    package_tier="application_prep",
                ),
                StudentProfileDB(
                    id=FREE_ID, username="synthetic_free", email="free@example.com", package_tier="free",
                ),
                StudentProfileDB(
                    id=PROFILE_ID, name="Anonymous", gpa=3.4, fields_of_interest=["stem"],
                    program_duration="bachelor", location_preference="romania",
                ),
            ])
            db.flush()  # PostgreSQL wants the account before its results
            db.add_all([
                QuizResultDB(
                    id=RESULT_ID, student_profile_id=ACCOUNT_ID, quiz_type="initial",
                    matched_universities=["Synthetic STEM"], quiz_answers={"fields_of_interest": ["stem"]},
                    created_at="2026-01-15T10:00:00",
                ),
                SavedQuizAttemptDB(
                    id=RESULT_ID, student_profile_id=ACCOUNT_ID, quiz_type="initial", quiz_label="Quick quiz",
                    matched_universities=["Synthetic STEM"], quiz_answers={"fields_of_interest": ["stem"]},
                    created_at="2026-01-15T10:00:01",
                ),
            ])
            db.commit()
        self.send("add-application")
        self.send("add-date")
        self.client.post("/api/application-documents", headers=self.headers[APPLICANT],
                         json={"application_id": 1, "documents": [{"kind": "diploma"}]})
        self.client.put("/api/training/cv/education", headers=self.headers[APPLICANT],
                        json={"content": [CV_PART], "revision": None})
        self.client.put("/api/training/letters/1/field", headers=self.headers[APPLICANT], json={"content": LETTER_PART, "revision": None})
        self.client.put("/api/training/recommendations/1/request", headers=self.headers[APPLICANT], json={"content": RECOMMENDATION_PART, "revision": None})
        self.send("add-application")
        self.revision = self.send("add-estimate").json().get("revision")
        self.caplog.clear()

    def send(self, name):
        method, path, sender, body = ENDPOINTS[name]
        if name == "change-estimate":
            body = {**body, "revision": self.revision}
        self.app.held.clear()
        self.app.escaped.clear()
        self.caplog.clear()
        return self.client.request(method, path, json=body, headers={**ORIGIN, **self.headers[sender]})

    def assert_hidden(self, response, method, template, error_type):
        """The response, log and connections follow the contract."""
        assert response.status_code == 500, response.text
        assert response.headers["content-type"] == "application/json", response.text
        assert response.json() == HIDDEN
        assert response.headers.get("Access-Control-Allow-Origin") == ORIGIN["Origin"]
        assert response.headers.get("Access-Control-Allow-Credentials") == "true"
        assert set(self.app.held) == {0}, "a connection was still held"
        assert self.app.escaped == [], "the server would log this exception with a traceback"

        records = [r for r in self.caplog.records if r.name != "httpx"]  # the test client's own log
        errors = [r.getMessage() for r in records if r.levelname in ("ERROR", "CRITICAL")]
        assert len(errors) == 1, errors
        for expected in (error_type, method, template):
            assert re.search(rf"(?<![\w/]){re.escape(expected)}(?![\w/?])", errors[0]), (expected, errors[0])
        assert re.search(r"\w+\.py\D+\d+", errors[0]), f"no code location: {errors[0]}"
        for record in records:
            assert not record.exc_info and not record.stack_info, "a traceback was logged"
            _assert_private(f"{record.getMessage()} {vars(record)}")


def _assert_private(text):
    private = [SECRET, USERNAME, PASSWORD, "owner@example.com", "computer_science", "SELECT", "INSERT", "eyJ"]
    for value in [*private, str(ACCOUNT_ID), str(PROFILE_ID), str(RESULT_ID), str(APPLICANT_ID), str(FREE_ID)]:
        assert value not in text, f"{value!r} was logged"


@pytest.fixture
def site(tmp_path, monkeypatch, caplog):
    cheap = CryptContext(schemes=["argon2"], argon2__time_cost=1, argon2__memory_cost=8, argon2__parallelism=1)
    monkeypatch.setattr(security, "pwd_context", cheap)
    monkeypatch.setitem(app.dependency_overrides, get_llm_settings, lambda: LLMSettings())  # disabled: no provider calls
    with temporary_database(tmp_path / "errors.db") as database:
        yield Site(database, caplog)


# --- Every endpoint ---


def test_every_endpoint_is_covered():
    covered = {(method, _shape(path)) for method, path, *_ in ENDPOINTS.values()}
    covered |= {("GET", "/api/questions/initial")}  # below: it sends no SQL
    cannot_fail = {("GET", "/"), ("GET", "/api/health")}  # they return a constant
    actual = {(method.upper(), _shape(path)) for path, item in app.openapi()["paths"].items() for method in item}
    assert covered | cannot_fail == actual


@every_endpoint
def test_database_error_is_hidden(site, name):
    """A real SQLAlchemy error, whose text holds the SQL and its parameters."""
    site.database.drop_tables()
    # Changing a package fails before its first SQL statement: the request has no `package_tier`.
    error_type = "AttributeError" if name == "upgrade-package" else site.database.missing_table_error
    method, path, *_ = ENDPOINTS[name]
    site.assert_hidden(site.send(name), method, _template(path), error_type)


@every_endpoint
def test_failure_at_any_statement_is_hidden_and_leaves_no_partial_data(site, name):
    database = site.database
    sent = []
    put_back = database.snapshot()

    def restore():
        database.fail_on = None
        put_back()

    database.fail_on = sent.append
    site.send(name)
    statements = list(sent)
    # Changing a package always fails before its first statement; the test above covers it.
    assert statements or name == "upgrade-package"
    method, path, *_ = ENDPOINTS[name]

    for position, failing in enumerate(statements):
        restore()
        before = database.rows()
        seen = []

        def fail_at_position(statement):
            seen.append(statement)
            if len(seen) == position + 1:
                _fail()

        database.fail_on = fail_at_position
        response = site.send(name)
        if name == "full-quiz-questions" and response.status_code == 200:
            continue  # the questions about courses are optional; without them the quiz still works
        site.assert_hidden(response, method, _template(path), "SyntheticFailure")
        if failing.split()[0] in ("INSERT", "UPDATE", "DELETE"):
            assert database.rows() == before, f"partial data after failing at: {failing.split('(')[0]}"


def test_failing_quick_quiz_questions_are_hidden(site, monkeypatch):
    monkeypatch.setenv("QUIZ_VERSION", "1")  # the version that asks these questions
    monkeypatch.setattr(InterviewSystem, "get_interview_questions", _fail)
    response = site.client.get("/api/questions/initial", headers=ORIGIN)
    site.assert_hidden(response, "GET", "/api/questions/initial", "SyntheticFailure")


@pytest.fixture
def synthetic_routes():
    """Routes that fail outside the database."""
    routes = list(app.router.routes)

    @app.get("/api/synthetic/{item_id}")
    async def failing(item_id: str):
        _fail()

    @app.get("/api/synthetic/{item_id}/result", response_model=int)
    async def invalid_result(item_id: str):
        return SECRET  # the validation error's text quotes this value

    yield
    app.router.routes[:] = routes


@pytest.mark.parametrize("suffix, error_type", [
    ("", "SyntheticFailure"), ("/result", "ResponseValidationError"),
])
def test_log_names_the_route_template_not_the_url(site, synthetic_routes, suffix, error_type):
    url = f"/api/synthetic/{ACCOUNT_ID}{suffix}?search={SECRET}"
    response = site.client.get(url, headers=ORIGIN)
    site.assert_hidden(response, "GET", f"/api/synthetic/{{item_id}}{suffix}", error_type)


# --- The real server ---


def _free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def test_server_output_has_one_line_and_no_traceback(tmp_path):
    """Uvicorn has its own error log, which the app's response does not show."""
    database, output, port = tmp_path / "server.db", tmp_path / "output.txt", _free_port()
    env = {k: v for k, v in os.environ.items() if k not in ("JWT_SECRET_KEY", "APP_ENV")}
    env["DATABASE_URL"] = f"sqlite:///{database}"
    with output.open("w") as stream:
        server = subprocess.Popen(
            [sys.executable, "-W", "ignore", "-m", "uvicorn", "app.main:app", "--port", str(port)],
            cwd=Path(__file__).resolve().parents[2], env=env, stdout=stream, stderr=stream,
        )
    try:
        with httpx.Client(base_url=f"http://127.0.0.1:{port}", trust_env=False) as client:
            deadline = time.monotonic() + 30
            while True:
                try:
                    assert client.get("/api/health").status_code == 200
                    break
                except httpx.TransportError:
                    assert server.poll() is None and time.monotonic() < deadline, output.read_text()
                    time.sleep(0.05)
            with sqlite3.connect(database) as connection:
                connection.execute("DROP TABLE student_profiles")
            response = client.post("/api/auth/login", json={"username": SECRET, "password": PASSWORD})
    finally:
        server.terminate()
        server.wait(timeout=10)

    text = output.read_text()
    assert (response.status_code, response.headers["content-type"]) == (500, "application/json"), text
    assert response.json() == HIDDEN
    _assert_private(text)
    assert "Traceback" not in text and "Exception in ASGI" not in text
    assert len([line for line in text.splitlines() if "OperationalError" in line]) == 1, text


# --- Refused requests ---


@pytest.mark.parametrize("change, message", [
    ({"password": "synthetic-no-digits"}, "Password must contain at least one number"),
    ({"email": None}, "Input should be a valid string"),
    ({"email": "missing"}, "Field required"),
], ids=["weak-password", "invalid-email", "missing-email"])
def test_a_refused_sign_up_does_not_repeat_the_password(site, change, message):
    """The sign-up page shows `msg`, so the reason has to stay."""
    body = {"username": "synthetic_new", "email": "new@example.com", "password": PASSWORD, **change}
    if body["email"] == "missing":
        del body["email"]  # then the default error would repeat the whole body
    response = site.client.post("/api/auth/register", json=body)
    assert response.status_code == 422
    assert body["password"] not in response.text
    [problem] = response.json()["detail"]
    assert set(problem) == {"type", "loc", "msg"}
    assert message in problem["msg"]


# --- Not errors ---


@pytest.mark.parametrize("question_id", [
    "course_interest_x", "course_interest_", "course_interest_1x", "course_interest_1.5",
])
def test_malformed_course_id_is_ignored(site, question_id):
    def submit(extra):
        response = site.client.post(
            "/api/submit/extended", json={"answers": FULL_ANSWERS + extra}, headers=site.headers[QUIZ])
        assert response.status_code == 200, response.text
        # The snapshot holds an expiry time, so two equal results can have different tokens.
        return {key: value for key, value in response.json().items() if key != "snapshot"}

    expected = submit([])
    assert expected["matches"]
    assert submit([{"question_id": question_id, "answer": "high"}]) == expected


@pytest.mark.parametrize("method, path, sender, body, status, detail", [
    ("POST", "/api/auth/login", None, {"username": USERNAME, "password": SECRET}, 401,
     "Incorrect username/email or password"),
    ("GET", "/api/questions/extended", None, None, 403, "This quiz session is invalid or has expired"),
    ("POST", "/api/feedback", QUIZ, {"rating": 6, "helpful": True}, 400, "Rating must be between 1 and 5"),
    ("POST", "/api/user/claim-package", SIGNED_IN, {"package_tier": "synthetic"}, 400, "Invalid package tier"),
    ("POST", "/api/llm/explain-results", SIGNED_IN, {"quiz_result_id": 1}, 404, None),
    ("GET", "/api/synthetic-unknown", None, None, 404, "Not Found"),
    ("DELETE", "/api/stats", None, None, 405, "Method Not Allowed"),
    ("POST", "/api/feedback", QUIZ, {}, 422, None),
])
def test_intended_errors_keep_their_status_and_text(site, method, path, sender, body, status, detail):
    response = site.client.request(method, path, json=body, headers=site.headers[sender])
    assert response.status_code == status
    assert response.json()["detail"] == detail if detail else response.json()["detail"] != HIDDEN["detail"]
    assert not [r for r in site.caplog.records if r.levelname in ("ERROR", "CRITICAL")]

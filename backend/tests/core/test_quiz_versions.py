"""Several quiz versions can exist, and every student keeps the version they started with.

Contract: docs/decisions/0016-quiz-versions.md, rules 1 to 5, and docs/decisions/0020-quiz-v2-default.md,
which makes version 2 the one that new quizzes use. Existing databases (rule 6) are
in test_quiz_version_columns.py and explanations (rule 7) in tests/llm/.
"""
import json
from dataclasses import FrozenInstanceError
from pathlib import Path

import jwt
import pytest
from fastapi.testclient import TestClient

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
from app.main import app
from app.matching.engine import MatchingEngine
from app.matching.refined_engine import RefinedMatchingEngine
from app.quiz.extended import ExtendedInterviewSystem
from app.quiz.initial import InterviewSystem
from tests.core.catalog_backend import CATALOG, BackendCopy
from tests.core.quiz_profile_tokens import HEADER, signed_token
from tests.core.synthetic_backend import temporary_database
from tests.core.synthetic_quiz_version import (
    FULL_QUESTION,
    PROGRAM_SCORE,
    QUICK_QUESTION,
    SECOND,
    UNIVERSITY_SCORE,
    register_second_version,
)

SETTING = "QUIZ_VERSION"
QUICK, SUBMIT_QUICK = "/api/questions/initial", "/api/submit/initial"
FULL, SUBMIT_FULL, FEEDBACK = "/api/questions/extended", "/api/submit/extended", "/api/feedback"
SAVE, RESULTS, ATTEMPTS = "/api/quiz/save-attempt", "/api/quiz/results", "/api/quiz/attempts"
REJECTED = {"detail": "This quiz session is invalid or has expired"}
SNAPSHOT = Path(__file__).resolve().parents[3] / "docs" / "quiz" / "quiz-v1-snapshot.json"

FIRST_ANSWERS = [{"question_id": "fields_of_interest", "answer": ["stem"]}]
SECOND_ANSWERS = [{"question_id": QUICK_QUESTION, "answer": ["business"]}]
ATTEMPT = {
    "quiz_type": "initial", "num_questions": 1, "main_match": "Synthetic University", "score_percentage": 80,
    "matched_universities": ["Synthetic University"], "quiz_answers": {"fields_of_interest": ["stem"]},
}
# Not integers that name an available version. Like other IDs in the API, only a JSON integer counts.
UNAVAILABLE = [0, -1, 3, 10**30, 1.5, True, None, "1", "abc", [1], {}]


@pytest.fixture(autouse=True)
def no_setting(monkeypatch):
    monkeypatch.delenv(SETTING, raising=False)


@pytest.fixture
def database(tmp_path):
    with temporary_database(tmp_path / "versions.db") as database:
        with SessionLocal() as db:
            db.add(UniversityDB(
                name="Synthetic University", city="Testville", country="Romania", size="medium",
                tuition_annual_eur=1000, tuition_eu=1000, avg_gpa=3.4, languages_offered=["English"],
                programs=[
                    ProgramDB(
                        name=f"Synthetic {field}", field=field, degree_level="bachelor", duration_years=3,
                        language="English", tuition_annual_eur=1000, courses=[CourseDB(name=f"Course of {field}")])
                    for field in ("stem", "business")
                ],
            ))
            db.add(StudentProfileDB(id=500, username="synthetic_owner", email="owner@example.com"))
            db.commit()
        yield database


@pytest.fixture
def client(database):
    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture
def second(monkeypatch):
    """The synthetic version is available, and no setting names it."""
    register_second_version(monkeypatch)


@pytest.fixture
def owner():
    return {"Authorization": f"Bearer {security.create_access_token({'user_id': 500})}"}


def _ok(response):
    assert response.status_code == 200, response.text
    return response.json()


def _submit(client, answers, headers=None, **body):
    return client.post(SUBMIT_QUICK, json={"answers": answers, **body}, headers=headers)


def _claims(token):
    return jwt.decode(token, security.SECRET_KEY, algorithms=[security.ALGORITHM])


def _ids(body):
    return [question["id"] for question in body["questions"]]


def _score(body):
    [score] = {match["match_score"] for match in body["matches"]}
    return score


def _profile():
    """A quiz profile as the quick quiz stores it."""
    with SessionLocal() as db:
        profile = StudentProfileDB(name="Anonymous", fields_of_interest=["stem"], program_duration="bachelor")
        db.add(profile)
        db.commit()
        return profile.id


def _token_headers(**claims):
    return {HEADER: signed_token({"type": "quiz_profile", "profile_id": _profile(), **claims})}


# --- Which versions exist ---


def test_version_1_is_still_todays_quiz():
    from app.quiz.versions import QUIZZES

    first = QUIZZES[1]
    assert (first.initial_interview, first.extended_interview) == (InterviewSystem, ExtendedInterviewSystem)
    assert (first.university_engine, first.program_engine) == (MatchingEngine, RefinedMatchingEngine)
    assert first.explainable is True
    with pytest.raises(FrozenInstanceError):
        first.explainable = False


# --- 1. The setting ---


@pytest.mark.parametrize("value, version", [
    (None, 2), ("", 2), (" ", 2), ("\t\n ", 2), ("1", 1), ("2", 2), (str(SECOND), SECOND)])
def test_setting_decides_the_version_of_a_new_quiz(second, monkeypatch, value, version):
    from app.quiz.versions import default_quiz_version

    if value is not None:
        monkeypatch.setenv(SETTING, value)
    assert default_quiz_version() == version


@pytest.mark.parametrize("value", ["0", "3", "-1", "1.0", "1,2", "abc", "true", "²"])
def test_an_unavailable_setting_is_an_error_that_names_the_available_versions(second, monkeypatch, value):
    from app.quiz.versions import default_quiz_version

    monkeypatch.setenv(SETTING, value)
    with pytest.raises(RuntimeError) as error:
        default_quiz_version()
    message = str(error.value).replace(value, "")  # the rejected value may be repeated
    assert SETTING in message and "1" in message and str(SECOND) in message


@pytest.fixture(scope="module")
def backend(tmp_path_factory):
    copy = BackendCopy(tmp_path_factory.mktemp("setting"))
    copy.catalog.write_bytes(CATALOG.read_bytes())
    return copy


@pytest.mark.parametrize("value", [str(SECOND), "0", "abc"])
def test_the_backend_does_not_start_with_an_unavailable_version(backend, value):
    run = backend.start(QUIZ_VERSION=value)
    assert not run.started
    assert SETTING in run.output and "1" in run.output.split(SETTING)[-1]


@pytest.mark.parametrize("value, version", [(None, 2), ("", 2), ("  ", 2), ("1", 1), ("2", 2)])
def test_the_backend_starts_with_an_available_version(backend, value, version):
    body = backend.start_ok("result = client.get('/api/questions/initial').json()", QUIZ_VERSION=value)
    assert body.get("quiz_version") == version


# --- 2. Quick quiz questions ---


@pytest.mark.parametrize("setting, version", [(None, 2), ("", 2), (" ", 2), ("1", 1)])
@pytest.mark.parametrize("language", ["en", "ro"])
def test_questions_name_their_version(client, monkeypatch, language, setting, version):
    if setting is not None:
        monkeypatch.setenv(SETTING, setting)
    body = _ok(client.get(QUICK, headers={"Accept-Language": language}))
    assert set(body) == {"questions", "quiz_version"}
    assert body["quiz_version"] == version and type(body["quiz_version"]) is int


def test_a_new_quiz_follows_the_setting_without_a_restart(client, second, monkeypatch):
    for value, version in ((str(SECOND), SECOND), ("1", 1)):
        monkeypatch.setenv(SETTING, value)
        body = _ok(client.get(QUICK))
        assert body["quiz_version"] == version
        assert (_ids(body) == [QUICK_QUESTION]) == (version == SECOND)


# --- 3. Submitting the quick quiz ---


def test_the_submitted_version_reads_and_scores_the_answers(client, second):
    body = _ok(_submit(client, SECOND_ANSWERS, quiz_version=SECOND))
    assert _score(body) == UNIVERSITY_SCORE
    with SessionLocal() as db:
        assert db.get(StudentProfileDB, body["profile_id"]).fields_of_interest == ["business"]


@pytest.mark.parametrize("given", [{}, {"quiz_version": 1}], ids=["missing", "version-1"])
def test_a_quiz_started_as_version_1_stays_version_1_after_the_setting_changes(client, second, monkeypatch, given):
    before = _ok(_submit(client, FIRST_ANSWERS))
    monkeypatch.setenv(SETTING, str(SECOND))
    after = _ok(_submit(client, FIRST_ANSWERS, **given))
    assert after["matches"] == before["matches"]
    assert _score(after) != UNIVERSITY_SCORE
    assert _claims(after["profile_token"])["quiz_version"] == 1


def test_a_quiz_started_as_version_2_stays_that_version_after_going_back_to_1(client, second, monkeypatch):
    monkeypatch.setenv(SETTING, "1")
    body = _ok(_submit(client, SECOND_ANSWERS, quiz_version=SECOND))
    assert _score(body) == UNIVERSITY_SCORE
    assert _claims(body["profile_token"])["quiz_version"] == SECOND


@pytest.mark.parametrize("signed_in", [False, True], ids=["visitor", "signed-in"])
@pytest.mark.parametrize("version", [SECOND, *UNAVAILABLE], ids=json.dumps)
def test_submitting_an_unavailable_version_stores_nothing(client, database, owner, version, signed_in):
    before = database.rows()
    response = _submit(client, FIRST_ANSWERS, owner if signed_in else None, quiz_version=version)
    assert response.status_code == 422, response.text
    assert database.rows() == before


@pytest.mark.parametrize("given", [{}, {"quiz_version": 1}], ids=["missing", "version-1"])
def test_version_1_begun_before_the_new_default_finishes_as_version_1(client, owner, monkeypatch, given):
    """The page of a student who is in the middle of the quiz, or one older than the versions."""
    monkeypatch.setenv(SETTING, "1")
    asked = _ids(_ok(client.get(QUICK)))
    assert "fields_of_interest" in asked
    monkeypatch.delenv(SETTING)

    quick = _ok(_submit(client, FIRST_ANSWERS, owner, **given))
    assert "scoring_version" not in quick  # only version 2's results have it
    assert _claims(quick["profile_token"])["quiz_version"] == 1
    headers = {HEADER: quick["profile_token"]}
    assert "stem_focus" in _ids(_ok(client.get(FULL, headers=headers)))
    full = _ok(client.post(SUBMIT_FULL, headers=headers, json={"answers": []}))
    assert (full["comparison"]["schema_version"], full["comparison"]["scoring_version"]) == ("1", "full-quiz-3")
    _ok(client.post(SAVE, json={**ATTEMPT, **given}, headers=owner))
    for path, key in ((RESULTS, "quiz_results"), (ATTEMPTS, "quiz_attempts")):
        [saved] = _ok(client.get(path, headers=owner))[key]
        assert saved["quiz_version"] == 1


# --- 4. The quiz profile token ---


@pytest.mark.parametrize("version, answers", [(1, FIRST_ANSWERS), (SECOND, SECOND_ANSWERS)])
def test_the_token_carries_the_version(client, second, version, answers):
    body = _ok(_submit(client, answers, quiz_version=version))
    claims = _claims(body["profile_token"])
    assert claims["quiz_version"] == version and type(claims["quiz_version"]) is int


@pytest.mark.parametrize("setting", ["", "1", str(SECOND)])
@pytest.mark.parametrize("claim, version", [({}, 1), ({"quiz_version": 1}, 1), ({"quiz_version": SECOND}, SECOND)],
                         ids=["no-version", "version-1", "second-version"])
def test_the_full_quiz_uses_only_the_tokens_version(client, second, monkeypatch, claim, version, setting):
    monkeypatch.setenv(SETTING, setting)
    headers, other = _token_headers(**claim), SECOND + 1 - version

    for params in ({}, {"quiz_version": other}):
        questions = _ok(client.get(FULL, headers=headers, params=params))
        assert (_ids(questions) == [FULL_QUESTION]) == (version == SECOND)
    for body, params in (({}, {}), ({"quiz_version": other}, {}), ({}, {"quiz_version": other})):
        result = _ok(client.post(SUBMIT_FULL, headers=headers, params=params, json={"answers": [], **body}))
        assert (_score(result) == PROGRAM_SCORE) == (version == SECOND)


def test_the_tokens_version_reads_the_full_quiz_answers(client, second, monkeypatch):
    seen = []

    class Observed(RefinedMatchingEngine):
        def find_program_matches(self, profile, extended_profile, limit=12):
            seen.append(extended_profile.specialization)
            return super().find_program_matches(profile, extended_profile, limit=limit)

    register_second_version(monkeypatch, program_engine=Observed)
    answers = [{"question_id": FULL_QUESTION, "answer": "synthetic"}]
    _ok(client.post(SUBMIT_FULL, headers=_token_headers(quiz_version=SECOND), json={"answers": answers}))
    assert seen == ["synthetic"]


@pytest.mark.parametrize("version", [SECOND, *UNAVAILABLE], ids=json.dumps)
@pytest.mark.parametrize("method, path, body", [
    ("GET", FULL, None), ("POST", SUBMIT_FULL, {"answers": []}), ("POST", FEEDBACK, {"rating": 5, "helpful": True}),
], ids=["questions", "full-quiz", "feedback"])
def test_a_token_of_an_unavailable_version_is_like_an_expired_one(client, database, method, path, body, version):
    headers = _token_headers(quiz_version=version)
    before = database.rows()
    response = client.request(method, path, headers=headers, json=body)
    assert (response.status_code, response.json()) == (403, REJECTED)
    assert response.headers["Cache-Control"] == "no-store"
    assert database.rows() == before


@pytest.mark.parametrize("claim", [{}, {"quiz_version": 1}], ids=["no-version", "version-1"])
def test_feedback_works_with_every_available_token(client, claim):
    _ok(client.post(FEEDBACK, headers=_token_headers(**claim), json={"rating": 5, "helpful": True}))


# --- 5. Saved results and attempts ---


def test_saved_results_keep_and_return_their_version(client, second, owner):
    for version, answers in ((1, FIRST_ANSWERS), (SECOND, SECOND_ANSWERS)):
        _ok(_submit(client, answers, owner, quiz_version=version))
    _ok(_submit(client, FIRST_ANSWERS, owner))
    saved = _ok(client.get(RESULTS, headers=owner))["quiz_results"]
    by_id = sorted(saved, key=lambda result: result["id"])
    assert [result["quiz_version"] for result in by_id] == [1, SECOND, 1]
    with SessionLocal() as db:
        assert [row.quiz_version for row in db.query(QuizResultDB).order_by(QuizResultDB.id)] == [1, SECOND, 1]


@pytest.mark.parametrize("setting", ["", str(SECOND)])
def test_saved_attempts_keep_and_return_their_version(client, second, owner, monkeypatch, setting):
    monkeypatch.setenv(SETTING, setting)  # must not decide the version of an attempt without one
    for given in ({"quiz_version": 1}, {"quiz_version": SECOND}, {}):
        _ok(client.post(SAVE, json={**ATTEMPT, **given}, headers=owner))
    saved = _ok(client.get(ATTEMPTS, headers=owner))["quiz_attempts"]
    by_id = sorted(saved, key=lambda attempt: attempt["id"])
    assert [attempt["quiz_version"] for attempt in by_id] == [1, SECOND, 1]
    with SessionLocal() as db:
        assert [row.quiz_version for row in db.query(SavedQuizAttemptDB).order_by(SavedQuizAttemptDB.id)] == [1, SECOND, 1]


@pytest.mark.parametrize("version", [SECOND, *UNAVAILABLE], ids=json.dumps)
def test_saving_an_attempt_of_an_unavailable_version_stores_nothing(client, database, owner, version):
    before = database.rows()
    response = client.post(SAVE, json={**ATTEMPT, "quiz_version": version}, headers=owner)
    assert response.status_code == 422, response.text
    assert database.rows() == before


@pytest.mark.parametrize("path, key, model", [
    (RESULTS, "quiz_results", QuizResultDB), (ATTEMPTS, "quiz_attempts", SavedQuizAttemptDB)])
def test_rows_without_a_version_are_version_1(client, owner, path, key, model):
    values = {"quiz_label": "Quick quiz"} if model is SavedQuizAttemptDB else {}
    with SessionLocal() as db:
        db.add(model(student_profile_id=500, quiz_type="initial", quiz_version=None, **values))
        db.commit()
    [saved] = _ok(client.get(path, headers=owner))[key]
    assert saved["quiz_version"] == 1


# --- Version 1 stays the same ---


def _localized(question, language):
    """A question in the snapshot as the API returns it in one language."""
    texts = ("question", "labels", "descriptions")
    return {key: value[language] if key in texts else value for key, value in question.items()}


FIELDS = ["stem", "business", "arts_humanities", "social_sciences", "health_medical", "engineering", "law",
          "education", "other"]


@pytest.mark.parametrize("language", ["en", "ro"])
def test_version_1_still_asks_the_questions_of_its_backup(client, monkeypatch, language):
    monkeypatch.setenv(SETTING, "1")
    backup = json.loads(SNAPSHOT.read_text(encoding="utf-8"))
    accept = {"Accept-Language": language}
    assert _ok(client.get(QUICK, headers=accept))["questions"] == [_localized(q, language) for q in backup["quick_quiz"]]

    assert set(backup["full_quiz_by_main_field"]) == set(FIELDS)
    for field in FIELDS:
        quick = _ok(_submit(client, [{"question_id": "fields_of_interest", "answer": [field]}]))
        questions = _ok(client.get(FULL, headers={**accept, HEADER: quick["profile_token"]}))["questions"]
        asked = [q for q in questions if not q["id"].startswith("course_interest_")]
        assert asked == [_localized(q, language) for q in backup["full_quiz_by_main_field"][field]]

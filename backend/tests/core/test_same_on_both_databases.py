"""What SQLite accepts or refuses is never an internal error on PostgreSQL (docs/decisions/0038-hosting-on-free-plans.md).

PostgreSQL stores no NUL character in a text, and its integer columns end at 2,147,483,647. Each endpoint gets its
usual request (test_internal_errors.py, which checks that none is missing) with one value changed at a time.
Without TEST_POSTGRES_URL these tests run on SQLite, where they are regression guards.
"""
import copy
import json
import re
from urllib.parse import quote

import pytest

from app.db.database import SessionLocal, UniversityDB
from app.db.queries import UniversityDatabaseQuery
from tests.core.synthetic_backend import ObservedApp, temporary_database
from tests.core.test_internal_errors import ENDPOINTS, ORIGIN, QUIZ, SECRET, _fail, site  # noqa: F401

NUL = "synthetic\0text"
# Changing a package always fails, whatever is sent (test_internal_errors.py).
NAMES = [name for name in ENDPOINTS if name != "upgrade-package"]
INTEGERS = [2**31, 2**63 - 1, 2**63, -(2**31) - 1, 10**30]


def _changed(value, replace):
    """Every copy of `value` in which one part is different, with the name of that part."""
    if isinstance(value, dict):
        for key, part in value.items():
            for name, other in _changed(part, replace):
                yield f"{key}.{name}", {**value, key: other}
    elif isinstance(value, list):
        for index, part in enumerate(value):
            for name, other in _changed(part, replace):
                yield f"{index}.{name}", [*value[:index], other, *value[index + 1:]]
    else:
        for other in replace(value):
            yield repr(other)[:40], other


def _with_nul(value):
    # A second way to write it: the text that was valid, with the character at the end.
    return [NUL, f"{value}\0"] if isinstance(value, str) else []


def _with_large_numbers(value):
    return INTEGERS if isinstance(value, int) and not isinstance(value, bool) else []


def _requests(name, replace):
    """The endpoint's requests with one changed value in the body or the path."""
    method, path, _, body = ENDPOINTS[name]
    for changed, other in _changed(copy.deepcopy(body), replace):
        yield changed, method, path, other
    if replace is _with_nul:
        if "?" in path:
            yield "search", method, path.replace(SECRET, quote(NUL)), body
        for match in re.finditer(r"(?<=/)[a-z-]+$", path):
            yield "last part of the path", method, path[:match.start()] + quote(NUL), body
    else:
        for match in re.finditer(r"(?<=/)\d+(?=/|$)", path):
            for number in INTEGERS:
                yield f"path {number}", method, path[:match.start()] + str(number) + path[match.end():], body


@pytest.mark.parametrize("replace", [_with_nul, _with_large_numbers], ids=["NUL", "large numbers"])
@pytest.mark.parametrize("name", NAMES)
def test_no_value_is_an_internal_error(site, name, replace):  # noqa: F811
    _, _, sender, _ = ENDPOINTS[name]
    requests = list(_requests(name, replace))
    if not requests:
        return  # nothing of this kind can be sent
    put_back = site.database.snapshot()
    failed = {}
    for changed, method, path, body in requests:
        put_back()
        if name == "change-estimate":
            body = {"revision": site.revision, **body}
        response = site.client.request(method, path, content=json.dumps(body), headers={
            "Content-Type": "application/json", **ORIGIN, **site.headers[sender]})
        if response.status_code >= 500:
            failed[changed] = [record.getMessage() for record in site.caplog.records if record.levelname == "ERROR"][-1:]
    assert failed == {}


# --- Numbers that JSON texts can hold and PostgreSQL's JSON cannot ---


@pytest.mark.parametrize("number", ["1e400", "NaN"])
@pytest.mark.parametrize("name, answers", [("save-attempt", "quiz_answers"), ("quick-quiz", "answers"), ("quick-quiz-signed-in", "answers")])
def test_an_answer_that_is_no_finite_number_is_not_an_internal_error(site, name, answers, number):  # noqa: F811
    """Python reads 1e400 as infinity. SQLite stores it in a JSON text, and PostgreSQL refuses the text."""
    method, path, sender, body = ENDPOINTS[name]
    body = {**body, answers: {"program_duration": "PLACE"} if answers == "quiz_answers" else [
        *body["answers"], {"question_id": "academic_level", "answer": "PLACE"}]}
    response = site.client.request(method, path, content=json.dumps(body).replace('"PLACE"', number), headers={
        "Content-Type": "application/json", **site.headers[sender]})
    assert response.status_code < 500, response.text


@pytest.mark.parametrize("parameter", ["city", "field", "search"])
def test_a_filter_of_the_universities_with_a_nul_finds_nothing_or_is_refused(site, parameter):  # noqa: F811
    response = site.client.get(f"/api/universities?{parameter}={quote(NUL)}")
    assert response.status_code in (200, 400, 422), response.text
    if response.status_code == 200:
        assert response.json()["universities"] == []


@pytest.mark.parametrize("version", [1, 2])
def test_quiz_answers_with_a_nul_or_a_large_number(site, monkeypatch, version):  # noqa: F811
    """Every question of both quizzes, because the answers of version 1 are stored as they are."""
    monkeypatch.setenv("QUIZ_VERSION", str(version))
    failed = []
    for questions, submit in (("/api/questions/initial", "/api/submit/initial"), ("/api/questions/extended", "/api/submit/extended")):
        headers = site.headers[QUIZ] if version == 1 else {}
        found = site.client.get(questions, headers=headers)
        if version == 2 and questions.endswith("extended"):
            continue  # its answers are checked like those of the quick quiz
        assert found.status_code == 200 and found.json()["questions"], found.text
        for question in [*(each["id"] for each in found.json()["questions"]), NUL, f"course_interest_{2**31}", f"course_interest_{2**63}"]:
            for answer in (NUL, [NUL], {NUL: NUL}, *INTEGERS, [2**63]):
                body = {"answers": [{"question_id": question, "answer": answer}], **({"quiz_version": 2} if version == 2 else {})}
                response = site.client.post(submit, json=body, headers=headers)
                if response.status_code >= 500:
                    failed.append((submit, question, answer))
    assert failed == []


# --- The language question of quiz version 1 ---

OFFERED = [["English"], ["Romanian"], ["Romanian", "English"], ["French", "German"], ["Englishman"], [], None]
FOUND = {
    "english_only": ["U0", "U2"], "romanian_only": ["U1", "U2"], "either": ["U0", "U1", "U2"], "multilingual": ["U2", "U3"],
    None: [f"U{number}" for number in range(len(OFFERED))],
}


@pytest.fixture
def universities(tmp_path):
    with temporary_database(tmp_path / "languages.db") as database:
        with SessionLocal() as db:
            db.add_all(UniversityDB(
                name=f"U{number}", name_en=f"U{number}", city="Testville", country="Romania", tuition_eu=1000, languages_offered=languages,
            ) for number, languages in enumerate(OFFERED))
            db.commit()
        yield database


@pytest.mark.parametrize("preference", FOUND)
def test_the_language_preference_finds_the_same_universities(universities, preference):
    query = UniversityDatabaseQuery()
    try:
        assert sorted(each.name for each in query.get_all_universities(preference)) == FOUND[preference]
    finally:
        query.db.close()


@pytest.mark.parametrize("preference", [preference for preference in FOUND if preference])
def test_the_quick_quiz_of_version_1_works_with_every_language_answer(universities, preference):
    answers = {"program_duration": "bachelor", "location_preference": "romania", "language_preference": preference}
    response = ObservedApp(universities).client().post("/api/submit/initial", json={
        "answers": [{"question_id": name, "answer": answer} for name, answer in answers.items()]})
    assert response.status_code == 200, response.text
    found = {match["university_name"] for match in response.json()["matches"]}
    assert found and found <= set(FOUND[preference])


# --- The health checks ---


@pytest.mark.parametrize("path", ["/", "/api/health"])
def test_a_health_check_does_not_touch_the_database(universities, path):
    """Regression guard: it must work without a database, and not wake one."""
    universities.fail_on = _fail
    used = len(universities.connections)
    response = ObservedApp(universities).client().get(path)
    assert (response.status_code, response.json()["status"]) == (200, "ok")
    assert len(universities.connections) == used

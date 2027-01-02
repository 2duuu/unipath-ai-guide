"""Switching between AI services through the API, with the settings of the environment (docs/decisions/0035-switching-between-ai-services.md).

The services are functions behind the real HTTP client, so nothing is sent. The pauses and the total time: test_switching.py.
"""
import json
import logging
import sqlite3
from contextlib import closing

import httpx
import pytest
from sqlalchemy.exc import OperationalError

from app.db.database import ProgramDB, QuizResultDB, SessionLocal, UniversityDB
from app.llm.config import get_llm_settings
from app.llm.service import get_llm_provider
from app.main import app
from tests.core.catalog_backend import OLD_CATALOG, BackendCopy, write_catalog
from tests.llm.helpers import COMPLETE_ANSWERS, current_month
from tests.llm.rephrasing import BODY, GOOD, TRAINING, URL, suggesting
from tests.llm.test_interview import DONE
from tests.llm.test_interview import BODY as INTERVIEW_BODY
from tests.llm.test_interview import URL as INTERVIEW
from tests.llm.test_letter_interview import BODY as LETTER_BODY
from tests.llm.test_letter_interview import LETTERS, PROGRAM
from tests.llm.test_rephrase import ENVIRONMENT, environment  # noqa: F401 (a fixture)

BACKUPS = {
    "LLM_SERVICE_NAME": "Alpha", "LLM_MODEL": "m1", "LLM_API_KEY": "zz-key-1", "LLM_MAX_RETRIES": "3", "SYNTHETIC_KEY": "zz-key-2",
    "LLM_BACKUPS": json.dumps([
        {"service_name": "Beta", "base_url": "https://two.example.test/v1", "model": model, "api_key_variable": "SYNTHETIC_KEY"} for model in ("m2", "m3")
    ]),
}
ALONE = {**BACKUPS, "LLM_BACKUPS": ""}


def answering(text, tokens=(7, 3)):
    usage = dict(zip(("prompt_tokens", "completion_tokens"), tokens))
    return lambda: httpx.Response(200, json={"choices": [{"message": {"content": text}}], "usage": usage})


def failing(status, **headers):
    return lambda: httpx.Response(status, text="zz body", headers=headers)


class Site:
    def __init__(self, rephrasing, set_environment):
        self.rephrasing, self.database, self.usage = rephrasing, rephrasing.database, rephrasing.usage
        self.set_environment = set_environment
        self.replies = dict.fromkeys(("m1", "m2", "m3"), answering(suggesting(GOOD)))
        self.asked, self.held = [], []
        app.dependency_overrides.pop(get_llm_settings, None)
        app.dependency_overrides.pop(get_llm_provider, None)
        self.configure()

    def configure(self, values=BACKUPS, **changes):
        self.set_environment({**ENVIRONMENT, **values, **changes})

    def answer(self, request):
        model = json.loads(request.content)["model"]
        self.asked.append(model)
        self.held.append(self.database.engine.pool.checkedout())
        return self.replies[model]()

    def ask(self):
        """Which models were asked, and the suggestions or the reason for having none."""
        self.asked = []
        answer = self.rephrasing.ask()
        return self.asked, answer["fallback_reason"] or answer["suggestions"]

    def pauses(self):
        return self.database.rows().get("llm_pauses", [])


@pytest.fixture
def site(rephrasing, environment, monkeypatch):  # noqa: F811
    site = Site(rephrasing, environment)
    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", lambda _, request: site.answer(request))
    return site


ROW = (current_month(), "rephrase_cv")


# --- What the student is told ---


@pytest.mark.parametrize("failed, answer", [
    ((), [GOOD]), (("m1",), [GOOD]), (("m1", "m2", "m3"), "provider_unavailable"),
], ids=["first", "backup", "none"])
def test_no_answer_names_a_service_or_a_model(site, failed, answer):
    site.replies.update(dict.fromkeys(failed, failing(429)))
    training = site.rephrasing.owner.send("GET", TRAINING)
    assert training.json()["rephrase"] is True
    assert site.asked == []
    rephrased = site.rephrasing.post()
    assert (rephrased.json()["fallback_reason"] or rephrased.json()["suggestions"]) == answer
    assert site.asked == ["m1", "m2", "m3"][:len(failed) + 1]
    for response in (training, rephrased):
        shown = f"{response.text} {response.headers}"
        assert [name for name in ("Alpha", "Beta", "m1", "m2", "m3", "example.test") if name in shown] == []


def test_in_production_backups_change_nothing(site):
    site.configure(APP_ENV="production")
    assert site.rephrasing.training()["rephrase"] is False
    assert site.ask() == ([], "disabled")


# --- Switching ---


def test_the_next_service_answers_and_only_its_answer_is_counted(site):
    site.replies.update(m1=failing(429), m2=answering(suggesting(GOOD), (321, 45)))
    assert site.ask() == (["m1", "m2"], [GOOD])
    assert site.ask() == (["m2"], [GOOD])
    assert site.usage() == [(site.rephrasing.owner.id, *ROW, 321, 45)] * 2
    [(service, until)] = site.pauses()
    assert service == "Alpha/m1" and isinstance(until, float)


@pytest.mark.parametrize("status, later", [(429, []), (400, ["m1", "m2", "m3"])])
def test_when_no_service_answers_each_was_asked_once(site, status, later):
    site.replies = dict.fromkeys(site.replies, failing(status))
    assert site.ask() == (["m1", "m2", "m3"], "provider_unavailable")
    assert site.ask() == (later, "provider_unavailable")
    assert site.usage() == []


@pytest.mark.parametrize("text", ["not JSON", "", suggesting("Admission is guaranteed.")], ids=["not-json", "empty", "refused"])
def test_an_answer_that_fails_the_checks_does_not_go_to_another_service(site, text):
    site.replies["m1"] = answering(text)
    assert site.ask() == (["m1"], "invalid_output")
    assert site.pauses() == [] and len(site.usage()) == 1


def test_the_budget_is_one_total_for_all_services(site):
    site.configure(LLM_MONTHLY_TOKENS_APPLICATION_PREP="100000")
    site.replies.update(m1=answering(suggesting(GOOD), (60_000, 0)), m2=answering(suggesting(GOOD), (40_000, 0)))
    assert site.ask() == (["m1"], [GOOD])
    site.replies["m1"] = failing(429)
    assert site.ask() == (["m1", "m2"], [GOOD])
    assert site.ask() == ([], "budget_exceeded")


@pytest.mark.parametrize("retries", [0, 2])
def test_without_backups_the_retries_are_as_before_and_nothing_is_paused(site, retries):
    site.configure(ALONE, LLM_MAX_RETRIES=str(retries))
    site.replies["m1"] = failing(429, **{"Retry-After": "60"})
    for _ in range(2):
        assert site.ask() == (["m1"] * (retries + 1), "provider_unavailable")
    assert site.pauses() == []


# --- The database ---


def _explain(site):
    with SessionLocal() as db:
        university = UniversityDB(name="Synthetic University", city="Testville", country="Romania", tuition_annual_eur=1000, avg_gpa=3.5, languages_offered=["English"])
        university.programs = [ProgramDB(name="Synthetic program", field="engineering")]
        result = QuizResultDB(
            student_profile_id=site.rephrasing.owner.id, quiz_type="initial", matched_universities=["Synthetic University"], quiz_answers=COMPLETE_ANSWERS,
        )
        db.add_all([university, result])
        db.commit()
        return "/api/llm/explain-results", {"quiz_result_id": result.id}


def _letter(write):
    return lambda site: (f"{LETTERS}/{site.rephrasing.owner.apply(**PROGRAM)['id']}/interview", {**LETTER_BODY, "write": write})


# How many answers of the AI each one uses: an interview for the CV that is done asks for the text at once. One for a letter writes only when it is
# asked to (docs/decisions/0041-the-whole-letter-from-the-answers.md), and asks for a paragraph once more if it is refused.
REQUESTS = {
    "rephrase": (lambda _: (URL, BODY), 1), "cv-interview": (lambda _: (INTERVIEW, INTERVIEW_BODY), 2),
    "letter-question": (_letter(False), 1), "letter-paragraph": (_letter(True), 2), "explain-results": (_explain, 1),
}


@pytest.mark.parametrize("prepare, answers", REQUESTS.values(), ids=REQUESTS)
@pytest.mark.parametrize("settings", [BACKUPS, ALONE], ids=["backups", "alone"])
def test_no_connection_is_held_while_a_service_is_asked(site, settings, prepare, answers):
    site.configure(settings, LLM_MAX_RETRIES="1")
    url, body = prepare(site)
    replies = [failing(500), *[answering(DONE)] * answers]
    site.replies = dict.fromkeys(site.replies, lambda: replies.pop(0)())
    looks = []  # connections in use at each look at the pauses

    def watch(statement):
        if "llm_pauses" in statement:
            looks.append(site.database.engine.pool.checkedout())

    site.database.fail_on = watch
    response = site.rephrasing.owner.send("POST", url, body)
    assert response.status_code == 200, response.text
    assert site.held == [0] * (answers + 1), "connections held as each service was asked"
    assert set(looks) == ({1} if settings is BACKUPS else set()), "a look at the pauses needs only its own connection"
    assert set(site.rephrasing.app.held) == {0}
    assert len(site.usage()) == answers


@pytest.mark.parametrize("broken", [("SELECT", "INSERT", "UPDATE", "DELETE", "REPLACE"), ("INSERT", "UPDATE", "DELETE", "REPLACE")], ids=["all", "writes"])
def test_the_student_gets_the_answer_when_the_pauses_cannot_be_stored(site, broken):
    refused = []

    def refuse(statement):
        if "llm_pauses" in statement and statement.lstrip().upper().startswith(broken):
            refused.append(statement)
            raise OperationalError(statement, {}, sqlite3.OperationalError("synthetic"))

    site.database.fail_on = refuse
    site.replies["m1"] = failing(500)
    for _ in range(2):
        assert site.ask() == (["m1", "m2"], [GOOD])
    assert refused != [] and len(site.usage()) == 2
    assert set(site.held) == set(site.rephrasing.app.held) == {0}


def test_an_existing_database_gets_the_table_and_keeps_a_pause_after_a_restart(tmp_path):
    backend = BackendCopy(tmp_path)
    write_catalog(backend.catalog, OLD_CATALOG)
    backend.start_ok()

    def run(statement):
        with closing(sqlite3.connect(backend.database)) as db:
            rows = db.execute(statement).fetchall()
            db.commit()
            return rows

    run("DROP TABLE IF EXISTS llm_pauses")
    backend.start_ok()
    assert [(name, key) for _, name, _, _, _, key in run("PRAGMA table_info(llm_pauses)")] == [("service", 1), ("until", 0)]
    run("INSERT INTO llm_pauses VALUES ('Alpha/m1', 1800000000.5)")
    backend.start_ok()
    assert run("SELECT * FROM llm_pauses") == [("Alpha/m1", 1800000000.5)]


# --- The log ---


def test_nothing_private_is_logged_or_stored(site, caplog):
    site.replies.update(m1=failing(401), m2=failing(429))
    caplog.set_level(logging.DEBUG)
    assert site.ask() == (["m1", "m2", "m3"], [GOOD])
    logged = "\n".join(f"{each.getMessage()} {each.exc_text or ''}" for each in caplog.records if each.name.startswith("app"))
    assert "Alpha" in logged and "401" in logged and "Beta" in logged and "429" in logged
    private = ["zz", "example.test", BODY["title"], BODY["text"], BODY["answers"][0]["answer"], GOOD, "synthetic_owner"]
    assert [each for each in private if each in logged] == []
    assert sorted(service for service, _ in site.pauses()) == ["Alpha/m1", "Beta/m2"]

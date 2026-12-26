"""Calls the rephrasing of the CV as a signed-in student, with a chosen provider and settings. All texts are synthetic."""
import json

from sqlalchemy import text as sql

from app.db.database import LLMUsageDB, SessionLocal
from app.llm.config import get_llm_settings
from app.llm.provider import FakeProvider
from app.llm.service import get_llm_provider
from app.main import app
from tests.core.synthetic_backend import ObservedApp
from tests.core.test_applications import Student
from tests.llm.helpers import current_month

TRAINING, URL = "/api/training", "/api/training/rephrase"
QUESTION = "What did you build, and who used it?"
ANSWERED = {"question": QUESTION, "answer": "a site for the chess club, 30 members"}
SKIPPED = {"question": "How long did it take you?", "answer": ""}
BODY = {"section": "activities", "title": "Programming club", "text": "I enjoy programming", "language": "en", "answers": [ANSWERED]}
RO_BODY = {
    "section": "activities", "title": "Clubul de programare", "text": "Îmi place să programez", "language": "ro",
    "answers": [{"question": "Ce ai construit și cine a folosit?", "answer": "un site pentru clubul de șah, 30 de membri"}],
}
GOOD = "Built the chess club's website, used by 30 members."
RO_GOOD = "Am construit site-ul clubului de șah, folosit de 30 de membri."


def suggesting(*suggestions):
    return json.dumps({"suggestions": list(suggestions)}, ensure_ascii=False)


def asking(question):
    return json.dumps({"question": question}, ensure_ascii=False)


class Rephrasing:
    def __init__(self, database, make_settings):
        self.database, self.make_settings = database, make_settings
        self.app = ObservedApp(database)
        self.client = self.app.client()
        self.owner = Student(self.client, "synthetic_owner")

    def configure(self, *replies, **settings):
        """The provider gives these answers. Rephrasing is on unless the settings say otherwise."""
        values = {"rephrase_enabled": True, "service_name": "Cloudflare", **settings}
        app.dependency_overrides[get_llm_settings] = lambda: self.make_settings(**values)
        provider = FakeProvider(list(replies) or [suggesting(GOOD)])
        app.dependency_overrides[get_llm_provider] = lambda: provider
        return provider

    def post(self, body=BODY, student=None, headers=None):
        return (student or self.owner).send("POST", URL, body, headers)

    def ask(self, body=BODY):
        """The answer: exactly one of a question, one or two suggestions, or a reason for having neither."""
        response = self.post(body)
        assert response.status_code == 200, response.text
        answer = response.json()
        assert set(answer) == {"question", "suggestions", "fallback_reason"}
        assert isinstance(answer["suggestions"], list) and len(answer["suggestions"]) <= 2
        assert [answer["question"] is not None, answer["suggestions"] != [], answer["fallback_reason"] is not None].count(True) == 1, answer
        return answer

    def suggestions(self, body, *suggestions):
        """What is left of the model's suggestions."""
        self.configure(suggesting(*suggestions))
        return self.ask(body)["suggestions"]

    def assert_fallback(self, reason, body=BODY):
        assert self.ask(body) == {"question": None, "suggestions": [], "fallback_reason": reason}

    def training(self, student=None):
        response = (student or self.owner).send("GET", TRAINING)
        assert response.status_code == 200, response.text
        return response.json()

    def save(self, part, content):
        response = self.owner.send("PUT", f"{TRAINING}/cv/{part}", {"content": content, "revision": None})
        assert response.status_code == 200, response.text

    def add_usage(self, tokens, student=None, month=None, task="explain_results"):
        with SessionLocal() as db:
            db.add(LLMUsageDB(
                student_profile_id=(student or self.owner).id, month=month or current_month(), task=task,
                input_tokens=tokens, output_tokens=0, created_at="2026-01-01T00:00:00Z",
            ))
            db.commit()

    def usage(self):
        """Student, month, task and tokens of every row."""
        with SessionLocal() as db:
            return [(row.student_profile_id, row.month, row.task, row.input_tokens, row.output_tokens)
                    for row in db.query(LLMUsageDB).order_by(LLMUsageDB.id)]

    def refuse_usage(self):
        """The database refuses every new usage row, whatever code writes it."""
        with SessionLocal() as db:
            db.execute(sql("CREATE TRIGGER refuse_usage BEFORE INSERT ON llm_usage BEGIN SELECT RAISE(ABORT, 'synthetic'); END"))
            db.commit()


def strings_in(value):
    if isinstance(value, str):
        return [value]
    children = [*value, *value.values()] if isinstance(value, dict) else value if isinstance(value, list) else []
    return [each for child in children for each in strings_in(child)]


def user_text(request):
    """The texts in the user message, also when they are escaped in JSON."""
    try:
        return "\n".join(strings_in(json.loads(request.user)))
    except ValueError:
        return request.user


def sent_text(request):
    return f"{request.system}\n{request.user}\n{user_text(request)}"

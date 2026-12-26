"""Fixtures for the explain-results tests. See docs/contracts.md."""
import httpx
import pytest
from fastapi.testclient import TestClient

from app.core.security import create_access_token
from app.db.database import Base, engine
from app.main import app
from tests.core.synthetic_backend import temporary_database
from tests.llm.helpers import SyntheticData
from tests.llm.rephrasing import Rephrasing

GENEROUS_LIMIT = 1_000_000


@pytest.fixture(autouse=True)
def no_network(monkeypatch):
    """Fail any test that sends a real HTTP request, even if the code swallows the error."""
    attempts = []

    def refuse(self, request):
        attempts.append(str(request.url))
        raise httpx.ConnectError("network access is blocked in tests")

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", refuse)
    monkeypatch.setattr(httpx.AsyncHTTPTransport, "handle_async_request", refuse)
    yield
    assert attempts == []


@pytest.fixture
def data():
    assert engine.url.database.endswith(("test_unihub.db", "test_initial_quiz.db"))
    Base.metadata.create_all(bind=engine)
    synthetic = SyntheticData()
    yield synthetic
    synthetic.cleanup()


@pytest.fixture
def make_settings():
    """Complete, enabled settings that point to a host that cannot exist."""
    from app.llm.config import LLMSettings

    def make(**overrides):
        tiers = ("decision_clarity", "application_prep", "guided_support")
        values = {
            "enabled": True,
            "base_url": "https://llm.example.test/v1",
            "model": "synthetic-model",
            "api_key": "synthetic-key",
            "monthly_token_limits": dict.fromkeys(tiers, GENEROUS_LIMIT),
            **overrides,
        }
        return LLMSettings(**values)

    return make


class ExplainApi:
    """Calls the endpoint as a signed-in student, with a chosen provider and settings."""

    def __init__(self, make_settings):
        # A crash becomes a 500 response, as it would for a real client.
        self.client = TestClient(app, raise_server_exceptions=False)
        self.make_settings = make_settings

    def configure(self, provider=None, **settings):
        """Without a provider, the real get_llm_provider dependency runs."""
        from app.llm.config import get_llm_settings
        from app.llm.service import get_llm_provider

        app.dependency_overrides[get_llm_settings] = lambda: self.make_settings(**settings)
        if provider is not None:
            app.dependency_overrides[get_llm_provider] = lambda: provider

    def post(self, student_id, body):
        token = create_access_token({"user_id": student_id})
        return self.client.post(
            "/api/llm/explain-results", json=body, headers={"Authorization": f"Bearer {token}"}
        )

    def explain(self, scenario):
        return self.post(scenario.student_id, {"quiz_result_id": scenario.result_id})


@pytest.fixture
def api(make_settings):
    explain_api = ExplainApi(make_settings)
    yield explain_api
    app.dependency_overrides.clear()


@pytest.fixture
def disabled_api(api):
    api.configure(enabled=False)
    return api


@pytest.fixture
def rephrasing(tmp_path, make_settings):
    """A student with the package, on a database of their own (docs/decisions/0031-rephrasing-with-ai-in-the-cv.md)."""
    with temporary_database(tmp_path / "rephrasing.db") as database:
        yield Rephrasing(database, make_settings)
    app.dependency_overrides.clear()

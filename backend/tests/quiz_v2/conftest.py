import pytest
from fastapi.testclient import TestClient

from app.main import app
from tests.core.synthetic_backend import temporary_database
from tests.quiz_v2.helpers import Student


@pytest.fixture(autouse=True)
def default_settings(monkeypatch):
    for name in ("QUIZ_VERSION", "QUIZ_SAMPLE_DATA"):
        monkeypatch.delenv(name, raising=False)


@pytest.fixture
def database(tmp_path):
    with temporary_database(tmp_path / "quiz_v2.db") as database:
        yield database


@pytest.fixture
def client(database):
    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture
def student(client):
    return Student(client)

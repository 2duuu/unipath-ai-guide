"""POST /api/llm/explain-results: status codes, their order, and the response shape."""
import json

import pytest
from fastapi.testclient import TestClient

from app.llm.provider import FakeProvider
from app.main import app
from tests.llm.helpers import assert_deterministic, model_reply

URL = "/api/llm/explain-results"
FORBIDDEN = {"detail": "Your package does not include this feature"}
NOT_FOUND = {"detail": "Quiz result not found"}
LARGEST_ID = 2**63 - 1
MISSING_RESULT = {"quiz_result_id": 2_000_000_000}
INVALID_BODIES = [
    pytest.param({}, id="missing ID"),
    pytest.param({"quiz_result_id": None}, id="null ID"),
    pytest.param({"quiz_result_id": "abc"}, id="text ID"),
    pytest.param({"quiz_result_id": 1.5}, id="fractional ID"),
    pytest.param({"quiz_result_id": LARGEST_ID + 1}, id="ID above the database maximum"),
    pytest.param({"quiz_result_id": 10**30}, id="huge ID"),
    pytest.param({"quiz_result_id": 1, "match_score": 100}, id="extra field"),
]


@pytest.mark.parametrize("headers", [{}, {"Authorization": "Bearer not-a-token"}], ids=["missing", "invalid"])
@pytest.mark.parametrize("body", [{"quiz_result_id": 1}, {}], ids=["valid body", "invalid body"])
def test_missing_or_invalid_token_is_401_whatever_the_body(headers, body):
    response = TestClient(app).post(URL, json=body, headers=headers)
    assert response.status_code == 401
    assert isinstance(response.json()["detail"], str)


@pytest.mark.parametrize("tier", ["decision_clarity", "free"])
@pytest.mark.parametrize("body", INVALID_BODIES)
def test_invalid_body_is_422_before_the_package_check(disabled_api, data, tier, body):
    assert disabled_api.post(data.student(tier=tier), body).status_code == 422


@pytest.mark.parametrize("tier", ["free", None, "synthetic-unknown-package"])
def test_package_without_the_feature_is_403(disabled_api, data, tier):
    scenario = data.scenario(tier=tier)
    for response in (
        disabled_api.explain(scenario),
        disabled_api.post(scenario.student_id, MISSING_RESULT),
    ):
        assert (response.status_code, response.json()) == (403, FORBIDDEN)


def test_missing_result_and_another_students_result_are_indistinguishable(disabled_api, data):
    owner, stranger = data.scenario(), data.student()
    missing = disabled_api.post(stranger, MISSING_RESULT)
    foreign = disabled_api.post(stranger, {"quiz_result_id": owner.result_id})
    assert (missing.status_code, missing.json()) == (404, NOT_FOUND)
    assert (foreign.status_code, foreign.content) == (missing.status_code, missing.content)


def test_the_largest_valid_id_is_simply_not_found(disabled_api, data):
    response = disabled_api.post(data.student(), {"quiz_result_id": LARGEST_ID})
    assert (response.status_code, response.json()) == (404, NOT_FOUND)


def test_an_id_below_the_database_minimum_is_a_client_error(disabled_api, data):
    response = disabled_api.post(data.student(), {"quiz_result_id": -LARGEST_ID - 2})
    assert response.status_code in (404, 422)


@pytest.mark.parametrize("tier", ["decision_clarity", "application_prep", "guided_support"])
def test_every_package_with_the_feature_gets_an_explanation(disabled_api, data, tier):
    assert_deterministic(disabled_api.explain(data.scenario(tier=tier)), "disabled")


@pytest.mark.parametrize("method", ["llm", "deterministic"])
def test_response_has_exactly_the_agreed_shape(api, data, method):
    scenario = data.scenario()
    if method == "llm":
        api.configure(FakeProvider([json.dumps(model_reply(scenario.universities))]))
    else:
        api.configure(enabled=False)

    response = api.explain(scenario)

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {
        "schema_version", "quiz_result_id", "method", "fallback_reason", "summary", "universities", "evidence",
    }
    assert body["schema_version"] == "1"
    assert body["quiz_result_id"] == scenario.result_id
    assert body["method"] == method
    assert set(body["summary"]) == {"text", "evidence_ids"}
    for university in body["universities"]:
        assert set(university) == {
            "rank", "university_id", "university_name", "reasons", "tradeoffs", "missing_data",
        }
        for statement in university["reasons"] + university["tradeoffs"]:
            assert set(statement) == {"text", "evidence_ids"}
    for item in body["evidence"]:
        assert set(item) == {"id", "label", "value", "source", "retrieved_at", "verified"}
        assert isinstance(item["value"], str) and item["value"]
        assert item["label"].strip()


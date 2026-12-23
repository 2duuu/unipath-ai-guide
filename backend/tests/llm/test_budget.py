"""The monthly token budget: checked before a call, counted after every reported use."""
import json
import logging

import httpx
import pytest
from sqlalchemy import text

from app.db.database import LLMUsageDB
from app.llm.provider import FakeProvider, LLMResult, OpenAICompatibleProvider, ProviderError
from tests.llm.helpers import assert_deterministic, current_month, logged_text, model_reply

LIMIT = 100_000
LIMITS = {"decision_clarity": LIMIT}


@pytest.fixture
def scenario(data):
    return data.scenario()


@pytest.fixture
def provider(scenario):
    return FakeProvider([json.dumps(model_reply(scenario.universities))])


@pytest.mark.parametrize("used, max_output_tokens", [
    pytest.param(LIMIT, 1200, id="already used up"),
    pytest.param(LIMIT // 2, LIMIT * 3 // 4, id="maximum output would exceed it"),
    pytest.param(0, LIMIT, id="prompt estimate would exceed it"),
])
def test_over_the_limit_falls_back_without_a_call(api, data, scenario, provider, used, max_output_tokens):
    data.add_usage(scenario.student_id, used)
    api.configure(provider, monthly_token_limits=LIMITS, max_output_tokens=max_output_tokens)

    assert_deterministic(api.explain(scenario), "budget_exceeded")

    assert provider.requests == []
    assert total_usage(data, scenario) == (used, 0)


def test_usage_below_the_limit_allows_the_call(api, data, scenario, provider):
    data.add_usage(scenario.student_id, LIMIT // 2)
    api.configure(provider, monthly_token_limits=LIMITS)
    assert api.explain(scenario).json()["method"] == "llm"


def test_other_students_and_other_months_do_not_count(api, data, scenario, provider):
    data.add_usage(data.student(), LIMIT)
    data.add_usage(scenario.student_id, LIMIT, month="2000-01")
    api.configure(provider, monthly_token_limits=LIMITS)
    assert api.explain(scenario).json()["method"] == "llm"


def test_the_limit_of_the_students_own_package_applies(api, data, provider):
    limits = {"decision_clarity": 0, "guided_support": LIMIT}
    api.configure(provider, monthly_token_limits=limits)
    assert_deterministic(api.explain(data.scenario(tier="decision_clarity")), "budget_exceeded")
    assert provider.requests == []
    api.explain(data.scenario(tier="guided_support"))
    assert len(provider.requests) == 1


def test_accepted_answer_is_recorded_for_the_current_month(api, data, scenario, provider):
    api.configure(provider)
    api.explain(scenario)
    api.explain(scenario)
    assert total_usage(data, scenario) == (200, 100)
    assert {(row.month, row.task) for row in data.usage(scenario.student_id)} == {
        (current_month(), "explain_results")
    }


def test_rejected_answer_is_recorded(api, data, scenario):
    api.configure(FakeProvider([LLMResult(text="not JSON", input_tokens=321, output_tokens=123)]))
    assert_deterministic(api.explain(scenario), "invalid_output")
    assert total_usage(data, scenario) == (321, 123)


def test_recorded_usage_counts_towards_the_next_request(api, data, scenario):
    answer = json.dumps(model_reply(scenario.universities))
    provider = FakeProvider([LLMResult(text=answer, input_tokens=LIMIT, output_tokens=0)])
    api.configure(provider, monthly_token_limits=LIMITS)
    assert api.explain(scenario).json()["method"] == "llm"
    assert_deterministic(api.explain(scenario), "budget_exceeded")
    assert len(provider.requests) == 1


def test_failed_calls_without_reported_usage_add_nothing(api, data, scenario):
    api.configure(FakeProvider([ProviderError("synthetic")]))
    assert_deterministic(api.explain(scenario), "provider_unavailable")
    assert total_usage(data, scenario) == (0, 0)


def test_response_without_text_is_counted_and_not_retried(api, data, scenario, make_settings):
    calls = []

    def refuse(request):
        calls.append(request)
        usage = {"prompt_tokens": 321, "completion_tokens": 123}
        return httpx.Response(200, json={"choices": [{"message": {"content": None}}], "usage": usage})

    with httpx.Client(transport=httpx.MockTransport(refuse)) as client:
        api.configure(OpenAICompatibleProvider(make_settings(), client=client))
        assert_deterministic(api.explain(scenario), "invalid_output")
    assert len(calls) == 1
    assert total_usage(data, scenario) == (321, 123)


@pytest.fixture
def usage_cannot_be_stored(data):
    """Make the database refuse every new usage row, whatever code writes it."""
    data.db.execute(text(
        "CREATE TRIGGER refuse_usage BEFORE INSERT ON llm_usage BEGIN SELECT RAISE(ABORT, 'synthetic'); END"
    ))
    data.db.commit()
    yield
    data.db.execute(text("DROP TRIGGER refuse_usage"))
    data.db.commit()


@pytest.mark.parametrize("valid, expected", [
    (True, ("llm", None)),
    (False, ("deterministic", "invalid_output")),
], ids=["valid answer", "rejected answer"])
def test_student_gets_the_explanation_when_usage_cannot_be_stored(
    api, scenario, provider, usage_cannot_be_stored, caplog, valid, expected
):
    provider = provider if valid else FakeProvider(["not JSON"])
    api.configure(provider)

    response = api.explain(scenario)

    assert response.status_code == 200
    body = response.json()
    assert (body["method"], body["fallback_reason"]) == expected
    assert len(provider.requests) == 1
    assert any(r.levelno >= logging.ERROR and not r.name.startswith("sqlalchemy") for r in caplog.records)
    assert str(scenario.student_id) not in logged_text(caplog)


def test_usage_table_has_no_place_for_prompts_or_answers():
    assert LLMUsageDB.__tablename__ == "llm_usage"
    assert set(LLMUsageDB.__table__.columns.keys()) - {"id"} == {
        "student_profile_id", "month", "task", "input_tokens", "output_tokens", "created_at",
    }


def total_usage(data, scenario):
    rows = data.usage(scenario.student_id)
    return sum(row.input_tokens for row in rows), sum(row.output_tokens for row in rows)

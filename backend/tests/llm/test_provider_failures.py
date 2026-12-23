"""Timeouts and provider errors: bounded retries, then a deterministic explanation."""
import json
import logging

import pytest

from app.llm.provider import FakeProvider, ProviderError, ProviderTimeout
from tests.llm.helpers import assert_deterministic, logged_text, model_reply

DETAILS = "synthetic-host.internal refused synthetic-key"


@pytest.mark.parametrize("error", [ProviderTimeout, ProviderError])
@pytest.mark.parametrize("max_retries", [0, 1, 2])
def test_failure_falls_back_after_the_configured_retries(api, data, caplog, error, max_retries):
    scenario = data.scenario()
    provider = FakeProvider([error(DETAILS)])
    api.configure(provider, max_retries=max_retries)

    with caplog.at_level(logging.DEBUG):
        response = api.explain(scenario)

    body = assert_deterministic(response, "provider_unavailable")
    assert len(body["universities"]) == len(scenario.universities)
    assert len(provider.requests) == max_retries + 1
    for secret in DETAILS.split()[::2]:
        assert secret not in response.text
        assert secret not in logged_text(caplog)


@pytest.mark.parametrize("error", [ProviderTimeout, ProviderError])
def test_success_on_retry_uses_the_model_answer(api, data, error):
    scenario = data.scenario()
    provider = FakeProvider([error(DETAILS), json.dumps(model_reply(scenario.universities))])
    api.configure(provider)

    body = api.explain(scenario).json()

    assert (body["method"], body["fallback_reason"]) == ("llm", None)
    assert len(provider.requests) == 2


def test_logs_never_contain_the_prompt_or_student_data(api, data, caplog):
    scenario = data.scenario(name="Synthetic Studentname", email="synthetic@example.test")
    provider = FakeProvider([json.dumps(model_reply(scenario.universities, "synthetic-answer"))])
    api.configure(provider)

    with caplog.at_level(logging.DEBUG):
        assert api.explain(scenario).json()["method"] == "llm"

    logs = logged_text(caplog)
    [request] = provider.requests
    private = [request.user, request.system, "synthetic-answer", "Synthetic Studentname", "synthetic@example.test"]
    assert [text for text in private if text in logs] == []

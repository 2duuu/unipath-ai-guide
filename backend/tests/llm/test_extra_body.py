"""LLM_EXTRA_BODY: more fields for each request to the service (docs/decisions/0031-rephrasing-with-ai-in-the-cv.md). No service is called."""
import json

import httpx
import pytest

from app.llm.config import get_llm_settings
from app.llm.provider import LLMRequest, OpenAICompatibleProvider
from app.llm.service import get_llm_provider
from tests.llm.test_config import COMPLETE, settings_from  # noqa: F401 (a fixture)

THINKING = {"chat_template_kwargs": {"enable_thinking": False}}
REPHRASE = {"LLM_REPHRASE_ENABLED": "true", "LLM_SERVICE_NAME": "Synthetic Cloud"}
REQUEST = LLMRequest(system="synthetic instructions", user="synthetic data", max_output_tokens=321, temperature=0.4)


def _sent(settings):
    """The request that the real provider sends, answered here."""
    requests = []

    def answer(request):
        requests.append(request)
        return httpx.Response(200, json={"choices": [{"message": {"content": "synthetic"}}]})

    with httpx.Client(transport=httpx.MockTransport(answer)) as client:
        assert OpenAICompatibleProvider(settings, client=client).generate(REQUEST).text == "synthetic"
    [request] = requests
    return request


def _with(environment, value):
    return environment({**COMPLETE, **REPHRASE, "LLM_EXTRA_BODY": value})


def test_without_it_nothing_is_added(settings_from):  # noqa: F811
    for environment in (COMPLETE, {**COMPLETE, "LLM_EXTRA_BODY": "  "}, {**COMPLETE, "LLM_EXTRA_BODY": "{}"}):
        settings = settings_from(environment)
        assert settings.usable and settings.extra_body == {}
        assert set(json.loads(_sent(settings).content)) == {"model", "messages", "max_tokens", "temperature", "response_format"}


def test_its_fields_are_added_to_each_request(settings_from):  # noqa: F811
    settings = _with(settings_from, f" {json.dumps(THINKING)} ")
    assert settings.rephrase_usable
    body = json.loads(_sent(settings).content)
    plain = json.loads(_sent(settings_from({"LLM_EXTRA_BODY": ""})).content)
    assert body == {**plain, **THINKING}


def test_it_never_replaces_a_field_of_the_code(settings_from):  # noqa: F811
    fields = {
        "model": "zzother", "messages": [{"role": "system", "content": "zzother"}], "max_tokens": 99_999, "temperature": 2,
        "response_format": {"type": "zzother"}, **THINKING,
    }
    request = _sent(_with(settings_from, json.dumps(fields)))
    body = json.loads(request.content)
    assert "zzother" not in request.content.decode()
    assert (body["model"], body["max_tokens"], body["temperature"]) == (COMPLETE["LLM_MODEL"], 321, 0.4)
    assert [each["content"] for each in body["messages"]] == [REQUEST.system, REQUEST.user]
    assert body["response_format"] == {"type": "json_object"}
    assert request.headers["Authorization"] == f"Bearer {COMPLETE['LLM_API_KEY']}"


@pytest.mark.parametrize("value", ["{", "zzsecret", "[]", '["zzsecret"]', "null", "5", '"zzsecret"', '{"a": 1} zzsecret', "{'a': 1}", '{"zzsecret": NaN}', '{"zzsecret": Infinity}'])
def test_anything_but_a_json_object_turns_the_features_off(settings_from, caplog, value):  # noqa: F811
    settings = _with(settings_from, value)
    assert (settings.usable, settings.rephrase_usable, get_llm_provider(settings)) == (False, False, None)
    assert "extra_body" in caplog.text
    assert "zzsecret" not in caplog.text and COMPLETE["LLM_API_KEY"] not in caplog.text
    assert get_llm_settings().usable is False

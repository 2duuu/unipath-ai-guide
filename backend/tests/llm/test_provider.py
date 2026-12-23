"""OpenAICompatibleProvider over a mock transport, and FakeProvider's agreed behaviour."""
import json
import time

import httpx
import pytest

from app.llm.provider import (
    FakeProvider,
    LLMRequest,
    LLMResult,
    OpenAICompatibleProvider,
    ProviderError,
    ProviderTimeout,
)

KEY = "synthetic-key"
REQUEST = LLMRequest(system="synthetic instructions", user='{"synthetic": "evidence"}', max_output_tokens=321)
SUCCESS = {
    "choices": [{"message": {"role": "assistant", "content": "synthetic answer"}}],
    "usage": {"prompt_tokens": 12, "completion_tokens": 34, "total_tokens": 46},
}


@pytest.fixture
def generate(make_settings):
    """Run one generate() call against a handler; returns (result or error, requests sent)."""

    def run(handler):
        sent = []

        def record(request):
            sent.append(request)
            return handler(request)

        with httpx.Client(transport=httpx.MockTransport(record)) as client:
            provider = OpenAICompatibleProvider(make_settings(api_key=KEY), client=client)
            try:
                return provider.generate(REQUEST), sent
            except ProviderError as error:
                return error, sent

    return run


def test_success_returns_the_text_and_token_usage(generate):
    result, sent = generate(lambda request: httpx.Response(200, json=SUCCESS))
    assert result == LLMResult(text="synthetic answer", input_tokens=12, output_tokens=34)
    [request] = sent
    assert (request.method, str(request.url)) == ("POST", "https://llm.example.test/v1/chat/completions")
    body = json.loads(request.content)
    assert body["model"] == "synthetic-model"
    assert [(m["role"], m["content"]) for m in body["messages"]] == [
        ("system", REQUEST.system), ("user", REQUEST.user),
    ]
    assert body.get("max_tokens", body.get("max_completion_tokens")) == 321


def test_api_key_is_sent_only_in_the_authorization_header(generate):
    _, [request] = generate(lambda request: httpx.Response(200, json=SUCCESS))
    assert request.headers["Authorization"] == f"Bearer {KEY}"
    others = {name: value for name, value in request.headers.items() if name != "authorization"}
    assert KEY not in f"{request.url} {request.content.decode()} {others}"


def test_missing_usage_is_reported_as_zero_tokens(generate):
    result, _ = generate(lambda request: httpx.Response(200, json={"choices": SUCCESS["choices"]}))
    assert result == LLMResult(text="synthetic answer", input_tokens=0, output_tokens=0)


@pytest.mark.parametrize("error", [httpx.ReadTimeout, httpx.ConnectTimeout])
def test_timeout_is_a_provider_timeout(generate, error):
    assert_failed_once(generate(raising(error("synthetic"))), ProviderTimeout)


def test_connection_error_is_a_provider_error_but_not_a_timeout(generate):
    assert_failed_once(generate(raising(httpx.ConnectError("synthetic"))), ProviderError)


@pytest.mark.parametrize("status", [400, 401, 429, 500, 503])
def test_error_status_is_a_provider_error(generate, status):
    body = {"error": {"message": f"bad key {KEY}"}}
    assert_failed_once(generate(lambda request: httpx.Response(status, json=body)), ProviderError)


@pytest.mark.parametrize("content", [b"<html>synthetic gateway page</html>", b"", b"[]", b"null"],
                         ids=["HTML", "empty", "array", "null"])
def test_body_that_is_not_a_json_object_is_a_provider_error(generate, content):
    assert_failed_once(generate(lambda request: httpx.Response(200, content=content)), ProviderError)


@pytest.mark.parametrize("body", [
    {},
    {"choices": None},
    {"choices": []},
    {"choices": [{}]},
    {"choices": [{"message": None}]},
    {"choices": [{"message": {}}]},
    {"choices": [{"message": {"content": None, "refusal": "synthetic refusal"}}]},
], ids=["empty object", "null choices", "no choices", "no message", "null message", "no content", "null content"])
def test_response_without_text_is_an_empty_result_that_keeps_its_usage(generate, body):
    result, sent = generate(lambda request: httpx.Response(200, json={**body, "usage": SUCCESS["usage"]}))
    assert result == LLMResult(text="", input_tokens=12, output_tokens=34)
    assert len(sent) == 1


@pytest.mark.parametrize("usage, expected", [
    ({"prompt_tokens": None, "completion_tokens": None}, (0, 0)),
    ({"prompt_tokens": -1_000_000, "completion_tokens": 34}, (0, 34)),
    ({"prompt_tokens": 12, "completion_tokens": 2.5}, (12, 0)),
    ({"prompt_tokens": "12", "completion_tokens": 34}, (0, 34)),
    ({"prompt_tokens": 12}, (12, 0)),
    (None, (0, 0)),
    ("synthetic", (0, 0)),
], ids=["null counts", "negative", "fraction", "text", "one missing", "null usage", "usage is not an object"])
def test_unusable_token_counts_are_zero_and_keep_the_answer(generate, usage, expected):
    result, _ = generate(lambda request: httpx.Response(200, json={**SUCCESS, "usage": usage}))
    assert result == LLMResult(text="synthetic answer", input_tokens=expected[0], output_tokens=expected[1])


class SlowBody(httpx.SyncByteStream):
    """A valid answer sent one byte at a time; counts the bytes that were read."""

    def __init__(self, delay):
        self.content = json.dumps(SUCCESS).encode()
        self.delay = delay
        self.sent = 0

    def __iter__(self):
        for byte in self.content:
            time.sleep(self.delay)
            self.sent += 1
            yield bytes([byte])


def generate_from(make_settings, body, timeout_seconds):
    transport = httpx.MockTransport(lambda request: httpx.Response(200, stream=body))
    with httpx.Client(transport=transport) as client:
        settings = make_settings(timeout_seconds=timeout_seconds)
        return OpenAICompatibleProvider(settings, client=client).generate(REQUEST)


def test_reading_stops_once_the_timeout_has_passed_in_total(make_settings):
    """Every byte arrives in time, but the whole body would take about ten times the timeout."""
    body = SlowBody(delay=0.01)
    with pytest.raises(ProviderTimeout):
        generate_from(make_settings, body, timeout_seconds=len(body.content) * body.delay / 10)
    assert body.sent < len(body.content)


def test_an_answer_in_many_pieces_is_read_completely(make_settings):
    assert generate_from(make_settings, SlowBody(delay=0), timeout_seconds=10).text == "synthetic answer"


def test_the_configured_timeout_applies_to_the_default_client(make_settings, monkeypatch):
    timeouts = []

    def respond(self, request):
        timeouts.append(request.extensions["timeout"])
        return httpx.Response(200, json=SUCCESS)

    monkeypatch.setattr(httpx.HTTPTransport, "handle_request", respond)
    OpenAICompatibleProvider(make_settings(timeout_seconds=7)).generate(REQUEST)
    [timeout] = timeouts
    assert (timeout["connect"], timeout["read"]) == (7, 7)


def test_fake_provider_replays_replies_and_repeats_the_last():
    result = LLMResult(text="second", input_tokens=1, output_tokens=2)
    provider = FakeProvider(["first", result, ProviderTimeout("third"), lambda request: request.user])

    assert provider.generate(REQUEST) == LLMResult(text="first", input_tokens=100, output_tokens=50)
    assert provider.generate(REQUEST) == result
    with pytest.raises(ProviderTimeout):
        provider.generate(REQUEST)
    assert [provider.generate(REQUEST).text for _ in range(2)] == [REQUEST.user] * 2
    assert provider.requests == [REQUEST] * 5


def raising(error):
    def handler(request):
        raise error

    return handler


def assert_failed_once(outcome, expected_type):
    """The exact exception type, a single attempt, and no key in the message."""
    error, sent = outcome
    assert type(error) is expected_type
    assert len(sent) == 1
    assert KEY not in str(error)

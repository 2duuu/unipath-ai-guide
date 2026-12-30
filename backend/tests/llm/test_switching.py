"""Which AI service answers, for how long one is paused, and the total time (docs/decisions/0035-switching-between-ai-services.md).

The services are functions here, and the clock moves only when a test moves it. Through the API: test_switching_requests.py.
"""
import json
import logging
import time

import httpx
import pytest

from app.llm.switching import SwitchingProvider  # first, because the feature is this module
from app.db.database import LLMPauseDB, SessionLocal
from app.llm.config import LLMBackup
from app.llm.provider import LLMRequest, LLMResult, ProviderError
from tests.core.synthetic_backend import temporary_database
from tests.core.test_applications import SHORT

START = 1_800_000_000.0
MINUTE, HOUR, DAY = 60, 3600, 86_400
REQUEST = LLMRequest(system="zz instructions", user="zz student text", max_output_tokens=321, temperature=0.4)
FIRST, SECOND, THIRD = "Alpha/m1", "Beta/m2", "Beta/m3"
# What must never be in the log: the keys, the addresses, the bodies and the request.
PRIVATE = ("zz", "example.test")


def good(text="synthetic answer"):
    return httpx.Response(200, json={"choices": [{"message": {"content": text}}], "usage": {"prompt_tokens": 12, "completion_tokens": 34}})


def failing(status, body="zz body", **headers):
    return httpx.Response(status, headers={name.replace("_", "-"): value for name, value in headers.items()}, **(
        {"text": body} if isinstance(body, str) else {"json": body}))


class Services:
    """Three models at two companies. Each answers with its reply: a response, an error, or a function that returns one of them."""

    def __init__(self, make_settings, monkeypatch):
        self.now, self.running = START, 0.0
        self.asked, self.requests = [], []
        self.replies = dict.fromkeys(("m1", "m2", "m3"), good)
        self.settings = lambda **changes: make_settings(**{
            "service_name": "Alpha", "base_url": "https://one.example.test/v1", "model": "m1", "api_key": "zz-key-1", "max_retries": 3, "backups": [
                LLMBackup(service_name="Beta", base_url="https://two.example.test/v1", model="m2", api_key="zz-key-2", extra_body={"zz_effort": "none"}),
                LLMBackup(service_name="Beta", base_url="https://two.example.test/v1/", model="m3", api_key="zz-key-2", extra_body={}),
            ], **changes})
        self.client = httpx.Client(transport=httpx.MockTransport(self._answer))
        monkeypatch.setattr(time, "time", lambda: self.now)
        monkeypatch.setattr(time, "monotonic", lambda: self.running)

    def _answer(self, request):
        model = json.loads(request.content)["model"]
        self.asked.append(model)
        self.requests.append(request)
        reply = self.replies[model]
        reply = reply() if callable(reply) else reply
        if isinstance(reply, Exception):
            raise reply
        return reply

    def passes(self, seconds):
        self.now += seconds
        self.running += seconds

    def slowly(self, seconds, reply):
        def answer():
            self.passes(seconds)
            return reply() if callable(reply) else reply
        return answer

    def provider(self, **changes):
        return SwitchingProvider(self.settings(**changes), client=self.client)

    def ask(self, provider=None, **changes):
        """Which models were asked, and the answer or None. A new provider each time, as after a restart."""
        self.asked, self.requests = [], []
        try:
            return self.asked, (provider or self.provider(**changes)).generate(REQUEST)
        except ProviderError as error:
            assert [each for each in PRIVATE if each in str(error)] == []
            return self.asked, None


def pauses():
    with SessionLocal() as db:
        return {each.service: each.until for each in db.query(LLMPauseDB)}


def pause(service, until):
    with SessionLocal() as db:
        db.merge(LLMPauseDB(service=service, until=until))
        db.commit()


@pytest.fixture
def services(tmp_path, make_settings, monkeypatch):
    with temporary_database(tmp_path / "pauses.db") as database:
        services = Services(make_settings, monkeypatch)
        services.database = database
        yield services
        services.client.close()
        assert database.engine.pool.checkedout() == 0


ANSWER = LLMResult(text="synthetic answer", input_tokens=12, output_tokens=34)


# --- The order and what is sent ---


def test_the_first_service_that_works_answers(services):
    assert services.ask() == (["m1"], ANSWER)
    services.replies["m1"] = failing(500)
    assert services.ask() == (["m1", "m2"], ANSWER)
    services.replies["m2"] = failing(500)
    assert services.ask() == (["m2", "m3"], ANSWER), "a pause is of one model, not of its company"
    assert services.ask() == (["m3"], ANSWER)


def test_each_service_gets_its_own_address_key_model_and_fields(services):
    services.replies.update(m1=failing(400), m2=failing(400))
    changed = {"extra_body": {"zz_first": True, "model": "zz-other"}}
    assert services.ask(**changed) == (["m1", "m2", "m3"], ANSWER)
    keys = ["zz-key-1", "zz-key-2", "zz-key-2"]
    assert [str(each.url) for each in services.requests] == [f"https://{host}.example.test/v1/chat/completions" for host in ("one", "two", "two")]
    assert [each.headers["Authorization"] for each in services.requests] == [f"Bearer {key}" for key in keys]
    common = {
        "messages": [{"role": "system", "content": REQUEST.system}, {"role": "user", "content": REQUEST.user}],
        "max_tokens": 321, "temperature": 0.4, "response_format": {"type": "json_object"},
    }
    assert [json.loads(each.content) for each in services.requests] == [
        {**common, "model": "m1", "zz_first": True}, {**common, "model": "m2", "zz_effort": "none"}, {**common, "model": "m3"}]


def test_an_answer_without_text_does_not_lead_to_another_service(services):
    services.replies["m1"] = httpx.Response(200, json={"usage": {"prompt_tokens": 12, "completion_tokens": 34}})
    assert services.ask() == (["m1"], LLMResult(text="", input_tokens=12, output_tokens=34))
    assert pauses() == {}


# --- How long a service is paused ---


DAILY = {"errors": [{"code": 3036, "message": "zz account limited"}]}
WORDS = "zz you have used up your daily free allocation of 10,000 neurons"


@pytest.mark.parametrize("reply, seconds", [
    *((failing(429, Retry_After=value), seconds) for value, seconds in (
        ("30", 30), ("2.5", 2.5), ("1", 1), ("0", 1), ("0.2", 1), (str(DAY), DAY), (str(DAY + 1), DAY), ("999999999999", DAY),
        # Not usable
        ("-5", MINUTE), ("nan", MINUTE), ("inf", MINUTE), ("", MINUTE), ("zz", MINUTE), ("Wed, 30 Dec 2026 07:28:00 GMT", MINUTE),
    )),
    (failing(429), MINUTE), (failing(429, DAILY), HOUR), (failing(429, WORDS), HOUR),
    (failing(429, DAILY, Retry_After="30"), 30), (failing(429, WORDS, Retry_After="nan"), HOUR), (failing(429, DAILY, Retry_After="-5"), HOUR),
    # Near misses of the daily limit
    (failing(429, {"errors": [{"code": 30361, "message": "zz"}]}), MINUTE),
    (failing(429, {"error": {"code": "rate_limit_exceeded", "message": "zz limit 6000, used 3036"}}), MINUTE),
    (failing(500, WORDS), MINUTE), (failing(429, "zz" * 600_000), MINUTE),
    *((failing(status), MINUTE) for status in (408, 500, 502, 503, 504, 529)), (failing(503, Retry_After="5"), MINUTE),
    *((error("zz"), MINUTE) for error in (httpx.ConnectError, httpx.ReadError, httpx.ConnectTimeout, httpx.ReadTimeout)),
    *((httpx.Response(200, content=body), MINUTE) for body in (b"<html>zz</html>", b"", b"[]", b" " * 1_000_001)),
    *((failing(status), HOUR) for status in (401, 402, 403, 404)), (failing(403, Retry_After="5"), HOUR),
    *((failing(status), None) for status in (302, 400, 413, 422)), (failing(400, WORDS, Retry_After="30"), None),
], ids=lambda value: ascii(value)[:60] if not isinstance(value, httpx.Response) else f"{value.status_code}-{value.headers.get('Retry-After', '')}-{ascii(value.text[:40])}")
def test_the_pause_after_each_failure(services, caplog, reply, seconds):
    services.replies["m1"] = reply
    with caplog.at_level(logging.DEBUG):
        assert services.ask() == (["m1", "m2"], ANSWER)
    logged = [each for each in caplog.records if each.name.startswith("app")]
    text = " ".join(f"{each.getMessage()} {each.exc_text or ''}" for each in logged)
    assert "Alpha" in text and "Beta" not in text
    assert [each for each in PRIVATE if each in text] == []
    if isinstance(reply, httpx.Response) and not reply.is_success:
        assert str(reply.status_code) in text
    if reply is not None and seconds == HOUR and reply.status_code != 429:
        assert any(each.levelno >= logging.WARNING and "Alpha" in each.getMessage() for each in logged)

    services.replies["m1"] = good
    if seconds is None:
        assert pauses() == {}
        assert services.ask() == (["m1"], ANSWER)
        return
    assert pauses() == {FIRST: pytest.approx(START + seconds, abs=0.001)}
    services.passes(seconds - 0.01)
    assert services.ask() == (["m2"], ANSWER)
    services.passes(0.02)
    assert services.ask() == (["m1"], ANSWER)


def test_a_pause_is_seen_by_every_provider_and_over_for_all(services):
    running = services.provider()
    assert services.ask(running) == (["m1"], ANSWER)
    pause(FIRST, START + 100)  # by another process
    pause("Alpha/another model", START + 9999)
    assert services.ask(running) == services.ask() == (["m2"], ANSWER)
    services.passes(100.01)
    assert services.ask(running) == services.ask() == (["m1"], ANSWER)
    services.replies["m1"] = failing(500)  # again, with the old row still there
    services.ask(running)
    assert pauses()[FIRST] == pytest.approx(START + 160.01, abs=0.001)


@pytest.mark.parametrize("written, kept", [(5000, 5000), (10, MINUTE)], ids=["longer", "shorter"])
def test_a_new_pause_never_shortens_one_that_another_request_has_just_written(services, written, kept):
    def answer():
        pause(FIRST, START + written)
        return failing(500)

    services.replies["m1"] = answer
    assert services.ask() == (["m1", "m2"], ANSWER)
    assert pauses() == {FIRST: START + kept}


# --- When no service answers ---


@pytest.mark.parametrize("status, paused", [(400, []), (429, [FIRST, SECOND, THIRD])])
def test_each_service_is_asked_at_most_once(services, status, paused):
    services.replies = dict.fromkeys(services.replies, lambda: failing(status))
    assert services.ask() == (["m1", "m2", "m3"], None)
    assert sorted(pauses()) == paused
    assert services.ask() == ([] if paused else ["m1", "m2", "m3"], None)


# --- The total time ---


@pytest.mark.parametrize("timeout, given, paused", [
    (2, [2, 2, 2], [FIRST, SECOND, THIRD]),
    (10, [10, 10, 5], [FIRST, SECOND]),  # the last one was cut short
    (12.5, [12.5, 12.5], [FIRST, SECOND]),  # nothing is left
    (30, [25], []),
], **SHORT)
def test_all_tries_together_get_25_seconds(services, timeout, given, paused):
    limits = []

    def times_out(request):
        limit = request.extensions["timeout"]
        assert set(limit.values()) == {limit["read"]}, "the same limit for each step on the network"
        limits.append(limit["read"])
        services.passes(limit["read"])
        raise httpx.ReadTimeout("zz")

    services.client = httpx.Client(transport=httpx.MockTransport(times_out))
    assert services.ask(timeout_seconds=timeout) == ([], None)
    assert limits == pytest.approx(given)
    assert sorted(pauses()) == paused


class SlowBody(httpx.SyncByteStream):
    """An answer that never ends, with three seconds between its pieces."""

    def __init__(self, services):
        self.services = services

    def __iter__(self):
        for _ in range(100):
            self.services.passes(3)
            yield b" "


def test_a_slow_answer_is_cut_by_the_total_too(services):
    services.replies = dict.fromkeys(services.replies, lambda: httpx.Response(200, stream=SlowBody(services)))
    assert services.ask(timeout_seconds=10) == (["m1", "m2", "m3"], None)
    assert services.running <= 25 + 3
    assert sorted(pauses()) == [FIRST, SECOND]


def test_a_service_that_refuses_within_its_shorter_time_is_paused(services):
    slow = services.slowly(10, httpx.ReadTimeout("zz"))
    services.replies.update(m1=slow, m2=slow, m3=failing(429))
    assert services.ask(timeout_seconds=10) == (["m1", "m2", "m3"], None)
    assert sorted(pauses()) == [FIRST, SECOND, THIRD]


def test_the_time_starts_again_with_each_request(services):
    provider = services.provider(timeout_seconds=10)
    services.replies["m1"] = services.slowly(9, good)
    for _ in range(4):
        assert services.ask(provider) == (["m1"], ANSWER)


# --- Storage that does not work ---


def test_without_the_table_each_service_is_asked_as_if_nothing_was_paused(services):
    LLMPauseDB.__table__.drop(services.database.engine)
    services.replies["m1"] = failing(500)
    for _ in range(2):
        assert services.ask() == (["m1", "m2"], ANSWER)
    services.replies = dict.fromkeys(services.replies, lambda: failing(500))
    assert services.ask() == (["m1", "m2", "m3"], None)


# --- Failures that are not an ordinary refusal ---


def test_a_response_that_is_nested_too_deep_is_unreadable(services):
    services.replies["m1"] = httpx.Response(200, content=b"[" * 200_000)
    assert services.ask() == (["m1", "m2"], ANSWER)
    assert pauses() == {FIRST: START + MINUTE}


def test_a_key_that_cannot_be_sent_does_not_stop_the_other_services(services):
    # For example copied with an invisible character
    assert services.ask(api_key="zz-key-1\u200b") == (["m2"], ANSWER)

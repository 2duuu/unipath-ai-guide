"""Provider-agnostic LLM interface. Providers are stateless and make one attempt per call."""
import json
import re
import time
from typing import Any, Callable, List, Optional, Protocol, Union

import httpx
from pydantic import BaseModel

from app.llm.config import LLMSettings


MAX_RESPONSE_BYTES = 1_000_000
# How Cloudflare says that the free amount of the day is used up.
DAILY_LIMIT = re.compile(rb'"code"\s*:\s*"?3036\b|daily free allocation')


class LLMRequest(BaseModel):
    system: str
    user: str
    max_output_tokens: int
    temperature: float = 0


class LLMResult(BaseModel):
    text: str
    input_tokens: int
    output_tokens: int


class ProviderError(Exception):
    """The provider could not answer. Messages never contain response bodies or keys."""

    def __init__(self, message: str = "", status: Optional[int] = None, retry_after: str = "", is_daily_limit: bool = False):
        super().__init__(message)
        self.status = status  # of a refused request
        self.retry_after = retry_after  # the header as it was sent
        self.is_daily_limit = is_daily_limit


class ProviderTimeout(ProviderError):
    """The provider did not answer in time."""


class LLMProvider(Protocol):
    def generate(self, request: LLMRequest) -> LLMResult: ...


def estimate_tokens(text: str) -> int:
    """Deliberately high estimate, for budgeting before the real usage is known."""
    return len(text.encode("utf-8")) // 3 + 1


def _token_count(usage: Any, key: str) -> int:
    value = usage.get(key) if isinstance(usage, dict) else None
    return value if type(value) is int and value > 0 else 0


def _read(response: httpx.Response, deadline: float) -> bytes:
    content = bytearray()
    for chunk in response.iter_bytes():
        content += chunk
        # httpx limits each read; this limits a slow stream of small reads.
        if time.monotonic() > deadline:
            raise ProviderTimeout("LLM provider timed out")
        if len(content) > MAX_RESPONSE_BYTES:
            raise ProviderError("LLM provider returned too much data")
    return bytes(content)


def _refusal(response: httpx.Response, deadline: float) -> ProviderError:
    is_daily_limit = False
    if response.status_code == 429:
        try:
            is_daily_limit = bool(DAILY_LIMIT.search(_read(response, deadline)))
        except (ProviderError, httpx.HTTPError):
            pass  # the status alone says enough
    return ProviderError(
        f"LLM provider returned status {response.status_code}",
        response.status_code, response.headers.get("Retry-After", ""), is_daily_limit,
    )


class OpenAICompatibleProvider:
    """Any service with an OpenAI-style /chat/completions endpoint, hosted or self-hosted."""

    def __init__(self, settings: LLMSettings, client: Optional[httpx.Client] = None):
        self._settings = settings
        self._client = client

    def generate(self, request: LLMRequest) -> LLMResult:
        if self._client is not None:
            return self._generate(self._client, request)
        with httpx.Client() as client:
            return self._generate(client, request)

    def _generate(self, client: httpx.Client, request: LLMRequest) -> LLMResult:
        if not self._settings.api_key.isascii():  # such as an invisible character that was copied with it
            raise ProviderError("The key of the LLM provider cannot be sent")
        deadline = time.monotonic() + self._settings.timeout_seconds
        try:
            with client.stream(
                "POST",
                f"{self._settings.base_url.rstrip('/')}/chat/completions",
                headers={"Authorization": f"Bearer {self._settings.api_key}"},
                json={
                    **self._settings.extra_body,
                    "model": self._settings.model,
                    "messages": [
                        {"role": "system", "content": request.system},
                        {"role": "user", "content": request.user},
                    ],
                    "max_tokens": request.max_output_tokens,
                    "temperature": request.temperature,
                    "response_format": {"type": "json_object"},
                },
                timeout=self._settings.timeout_seconds,
            ) as response:
                if not response.is_success:
                    raise _refusal(response, deadline)
                content = _read(response, deadline)
        except httpx.TimeoutException:
            raise ProviderTimeout("LLM provider timed out") from None
        except (httpx.HTTPError, httpx.InvalidURL):
            raise ProviderError("LLM provider could not be reached") from None

        try:
            body = json.loads(content)
        except (ValueError, RecursionError):  # RecursionError: nested too deep
            body = None
        if not isinstance(body, dict):
            raise ProviderError("LLM provider returned an unreadable response")

        # Without text the result is empty, so its usage counts and validation rejects it.
        try:
            text = body["choices"][0]["message"]["content"]
        except (KeyError, IndexError, TypeError):
            text = None
        usage = body.get("usage")
        return LLMResult(
            text=text if isinstance(text, str) else "",
            input_tokens=_token_count(usage, "prompt_tokens"),
            output_tokens=_token_count(usage, "completion_tokens"),
        )


FakeReply = Union[str, LLMResult, Exception, Callable[[LLMRequest], str]]


class FakeProvider:
    """Deterministic provider for tests: no network, replies in order, the last one repeats."""

    def __init__(self, replies: List[FakeReply]):
        self._replies = list(replies)
        self.requests: List[LLMRequest] = []

    def generate(self, request: LLMRequest) -> LLMResult:
        self.requests.append(request)
        reply = self._replies[min(len(self.requests), len(self._replies)) - 1]
        if isinstance(reply, Exception):
            raise reply
        if isinstance(reply, LLMResult):
            return reply
        text = reply if isinstance(reply, str) else reply(request)
        return LLMResult(text=text, input_tokens=100, output_tokens=50)

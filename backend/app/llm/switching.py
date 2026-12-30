"""Asks the next AI service when one cannot answer. Contract: docs/decisions/0035-switching-between-ai-services.md"""
import logging
import math
import time
from typing import Optional, Set

import httpx
from sqlalchemy import update
from sqlalchemy.exc import SQLAlchemyError

from app.db.database import LLMPauseDB, SessionLocal
from app.llm.config import LLMBackup, LLMSettings
from app.llm.provider import LLMRequest, LLMResult, OpenAICompatibleProvider, ProviderError, ProviderTimeout

logger = logging.getLogger(__name__)

TOTAL_SECONDS = 25  # the page waits 30
MINUTE, HOUR, DAY = 60, 3600, 86_400


def _retry_after(value: str) -> Optional[float]:
    """The seconds in a Retry-After header, or None when it has something else, such as a date."""
    try:
        seconds = float(value)
    except ValueError:
        return None
    return seconds if math.isfinite(seconds) and seconds >= 0 else None


def _pause_seconds(error: ProviderError) -> Optional[float]:
    """How long to leave the service alone, or None when only this request was the problem."""
    if error.status is None or error.status == 408 or error.status >= 500:
        return MINUTE
    if error.status == 429:
        seconds = _retry_after(error.retry_after)
        if seconds is not None:
            return min(max(seconds, 1), DAY)
        return HOUR if error.is_daily_limit else MINUTE
    return HOUR if error.status in (401, 402, 403, 404) else None


def _paused() -> Set[str]:
    try:
        with SessionLocal() as db:
            return {name for (name,) in db.query(LLMPauseDB.service).filter(LLMPauseDB.until > time.time())}
    except SQLAlchemyError as error:
        logger.error("The pauses of AI services could not be read: %s", type(error).__name__)
        return set()


def _pause(name: str, seconds: float) -> None:
    until = time.time() + seconds
    try:
        with SessionLocal() as db:
            # Another request may just have written a longer pause, which stays.
            db.execute(update(LLMPauseDB).where(LLMPauseDB.service == name, LLMPauseDB.until < until).values(until=until))
            if db.get(LLMPauseDB, name) is None:
                db.add(LLMPauseDB(service=name, until=until))
            db.commit()
    except SQLAlchemyError as error:
        logger.error("The pause of an AI service could not be stored: %s", type(error).__name__)


class SwitchingProvider:
    """The services of the settings in order. Each is asked at most once for a request, and not while it is paused."""

    def __init__(self, settings: LLMSettings, client: Optional[httpx.Client] = None):
        self._settings = settings
        self._client = client
        first = LLMBackup.model_construct(
            service_name=settings.service_name, base_url=settings.base_url, model=settings.model,
            api_key=settings.api_key, extra_body=settings.extra_body,
        )
        self._services = [first, *settings.backups]

    def generate(self, request: LLMRequest) -> LLMResult:
        deadline = time.monotonic() + TOTAL_SECONDS
        paused = _paused()
        for service in self._services:
            name = f"{service.service_name}/{service.model}"
            left = deadline - time.monotonic()
            if name in paused:
                continue
            if left <= 0:
                break
            timeout = min(left, self._settings.timeout_seconds)
            settings = self._settings.model_copy(update={
                "base_url": service.base_url, "model": service.model, "api_key": service.api_key,
                "extra_body": service.extra_body, "timeout_seconds": timeout,
            })
            try:
                return OpenAICompatibleProvider(settings, self._client).generate(request)
            except ProviderError as error:
                self._handle(name, error, was_cut_short=timeout < self._settings.timeout_seconds)
        raise ProviderError("No LLM service could answer")

    @staticmethod
    def _handle(name: str, error: ProviderError, was_cut_short: bool) -> None:
        seconds = None if was_cut_short and isinstance(error, ProviderTimeout) else _pause_seconds(error)
        reason = f"status {error.status}" if error.status else type(error).__name__
        if error.status in (401, 402, 403, 404):
            reason += ", check its key and model"
        logger.warning("AI service %s failed (%s), paused for %d seconds", name, reason, seconds or 0)
        if seconds is not None:
            _pause(name, seconds)

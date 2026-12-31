"""The daily exchange rates of the European Central Bank, for the cost calculator.

Contract: docs/decisions/0036-cost-calculator.md, "Currencies". The request says nothing about a student.
"""
import logging
import os
import queue
import re
import threading
import time
from datetime import date, datetime, timedelta
from typing import Optional, get_args
from xml.etree import ElementTree

import httpx
from sqlalchemy.orm import Session

from app.api.cost_schemas import Currency
from app.db.database import ExchangeRatesDB

SOURCE_SETTING = "EXCHANGE_RATES_URL"
DEFAULT_SOURCE = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"
KEEP_FOR = timedelta(hours=6)
WAIT_AFTER_FAILURE = timedelta(minutes=10)
MAX_SECONDS = 5
MAX_BYTES = 100_000
MAX_RATE = 100_000
CURRENCIES = set(get_args(Currency)) - {"EUR"}
CUBE = "{http://www.ecb.int/vocabulary/2002-08-01/eurofxref}Cube"

logger = logging.getLogger(__name__)
#: One request to the source at a time.
_lock = threading.Lock()
_failed_at: Optional[datetime] = None


def now() -> datetime:
    return datetime.utcnow()


def _load(url: str) -> dict:
    """The rates of the source, or an error after the time that the whole request may take."""
    results: queue.Queue = queue.Queue()

    def load():
        try:
            results.put(_parse(_download(url)))
        except Exception as error:  # whatever a source can cause is a failure of the source
            results.put(error)

    # httpx limits each read but not a request with many small ones, so the wait has its own end.
    threading.Thread(target=load, daemon=True).start()
    result = results.get(timeout=MAX_SECONDS)
    if isinstance(result, Exception):
        raise result
    return result


def _download(url: str) -> bytes:
    deadline = time.monotonic() + MAX_SECONDS
    body = b""
    with httpx.stream("GET", url, timeout=MAX_SECONDS, headers={"User-Agent": "exchange-rates"}) as response:
        if response.status_code != 200:
            raise ValueError("Not a good answer")
        for part in response.iter_bytes():
            body += part
            # Also ends the thread when nobody waits for it any more.
            if len(body) > MAX_BYTES or time.monotonic() > deadline:
                raise ValueError("Too long")
    return body


def _parse(body: bytes) -> dict:
    if b"<!DOCTYPE" in body or b"\x00" in body:  # a zero byte: UTF-16, which could hide one
        raise ValueError("Not expected")
    [of_day] = [cube for cube in ElementTree.fromstring(body).iter(CUBE) if "time" in cube.attrib]
    day = of_day.attrib["time"]
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day, re.ASCII):
        raise ValueError("No day")
    date.fromisoformat(day)
    rates = {
        cube.attrib["currency"]: {"per_euro": float(cube.attrib["rate"]), "date": day}
        for cube in of_day.iter(CUBE) if cube.attrib.get("currency") in CURRENCIES
    }
    if not rates or not all(0 < rate["per_euro"] <= MAX_RATE for rate in rates.values()):
        raise ValueError("No usable rates")
    return rates


def _stored(db: Session) -> tuple[dict, bool]:
    """The last rates, and whether they are new enough."""
    stored = db.query(ExchangeRatesDB).first()
    known, fetched_at = (stored.rates, stored.fetched_at) if stored else ({}, None)
    db.rollback()  # holds no connection while the source answers
    return known, fetched_at is not None and now() - fetched_at < KEEP_FOR


def _is_pausing() -> bool:
    return _failed_at is not None and now() - _failed_at < WAIT_AFTER_FAILURE


def latest_rates(db: Session) -> dict:
    """By currency: how much of it one euro is, and of which day. Empty when no rates were ever received."""
    global _failed_at
    url = os.getenv(SOURCE_SETTING, DEFAULT_SOURCE)
    known, is_new = _stored(db)
    # While another request asks the source, the old rates are good enough. Only without any it waits for the answer.
    if is_new or not url or _is_pausing() or not _lock.acquire(blocking=not known):
        return known
    try:
        known, is_new = _stored(db)  # it can have come while this one waited
        if is_new or _is_pausing():
            return known
        try:
            rates = _load(url)
        except Exception as error:
            _failed_at = now()
            logger.warning("The exchange rates could not be loaded: %s", type(error).__name__)
            return known
        _failed_at = None
        db.merge(ExchangeRatesDB(id=1, rates=rates, fetched_at=now()))
        db.commit()
        return rates
    finally:
        _lock.release()

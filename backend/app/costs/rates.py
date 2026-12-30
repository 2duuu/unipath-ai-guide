"""The daily exchange rates of the European Central Bank, for the cost calculator.

Contract: docs/decisions/0036-cost-calculator.md, "Currencies". The request says nothing about a student.
"""
import logging
import os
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
#: One request to the source at a time. The others wait for its answer.
_lock = threading.Lock()
_failed_at: Optional[datetime] = None


def now() -> datetime:
    return datetime.utcnow()


def _download(url: str) -> bytes:
    deadline = time.monotonic() + MAX_SECONDS
    body = b""
    with httpx.stream("GET", url, timeout=MAX_SECONDS, headers={"User-Agent": "exchange-rates"}) as response:
        if response.status_code != 200:
            raise ValueError("Not a good answer")
        for part in response.iter_bytes():
            body += part
            # httpx limits each read; this limits a slow stream of small ones.
            if len(body) > MAX_BYTES or time.monotonic() > deadline:
                raise ValueError("Too long")
    return body


def _parse(body: bytes) -> dict:
    if b"<!DOCTYPE" in body:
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


def latest_rates(db: Session) -> dict:
    """By currency: how much of it one euro is, and of which day. Empty when no rates were ever received."""
    global _failed_at
    with _lock:
        stored = db.query(ExchangeRatesDB).first()
        known, fetched_at = (stored.rates, stored.fetched_at) if stored else ({}, None)
        db.rollback()  # holds no connection while the source answers
        url = os.getenv(SOURCE_SETTING, DEFAULT_SOURCE)
        time_now = now()
        is_new = fetched_at is not None and time_now - fetched_at < KEEP_FOR
        if not url or is_new or (_failed_at is not None and time_now - _failed_at < WAIT_AFTER_FAILURE):
            return known
        try:
            rates = _parse(_download(url))
        except (httpx.HTTPError, httpx.InvalidURL, ElementTree.ParseError, ValueError, KeyError) as error:
            _failed_at = time_now
            logger.warning("The exchange rates could not be loaded: %s", type(error).__name__)
            return known
        _failed_at = None
        db.merge(ExchangeRatesDB(id=1, rates=rates, fetched_at=time_now))
        db.commit()
        return rates

"""The daily exchange rates for the cost calculator (COST-1).

Contract: "Currencies" and "API" in docs/decisions/0036-cost-calculator.md.
The source is a small server on this computer that answers like the European Central Bank. All rates are invented. The time is
`app.costs.rates.now()`, a moment in UTC without a time zone. An estimate and its currency: test_cost_estimates.py.
"""
import itertools
import logging
import sqlite3
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from app.costs import rates
from app.db.database import SessionLocal
from tests.core.quiz_profile_tokens import signed_token
from tests.core.test_applications import SECRET, site  # noqa: F401

RATES = "/api/costs/rates"
FIRST = {"RON": 5.09, "SEK": 11.25, "HUF": 401.5, "GBP": 0.85}
LATER = {"RON": 5.2, "CHF": 0.95}


def bank_file(rates_by_currency, day="2026-12-30", before="", comment=""):
    """A file like the bank's, which also has currencies that the calculator does not."""
    time_of = "" if day is None else f" time='{day}'"
    cubes = "".join(f"<Cube currency='{currency}' rate='{rate}'/>" for currency, rate in rates_by_currency.items())
    return (
        f"<?xml version='1.0' encoding='UTF-8'?>{before}<gesmes:Envelope xmlns:gesmes='http://www.gesmes.org/xml/2002-08-01' "
        "xmlns='http://www.ecb.int/vocabulary/2002-08-01/eurofxref'><gesmes:subject>Reference rates</gesmes:subject>"
        f"<gesmes:Sender><gesmes:name>{SECRET}</gesmes:name></gesmes:Sender>{comment}"
        f"<Cube><Cube{time_of}>{cubes}</Cube></Cube></gesmes:Envelope>"
    )


def answer(rates_by_currency, day="2026-12-30"):
    return {currency: {"per_euro": rate, "date": day} for currency, rate in rates_by_currency.items()}


class Bank:
    """The source: what it answers, and what it was asked."""

    def __init__(self):
        self.status, self.body, self.asked = 200, bank_file({"USD": 1.1, **FIRST}), []
        self.arrived, self.may_answer, self.is_slow = threading.Event(), threading.Event(), False
        self.has_slow_headers = False
        self.may_answer.set()
        bank = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                bank.asked.append(f"{self.path}\n{self.headers}")
                bank.arrived.set()
                bank.may_answer.wait(timeout=10)
                try:
                    self.send_response(bank.status)
                    for index in range(24 if bank.has_slow_headers else 0):
                        self.send_header(f"X-Synthetic-{index}", "1")
                        self.flush_headers()
                        time.sleep(0.5)
                    self.end_headers()  # without a length, as a source can do
                    body = bank.body.encode()
                    if bank.is_slow:  # never silent for long, but never done in time
                        for index in range(24):
                            self.wfile.write(body[index:index + 1])
                            self.wfile.flush()
                            time.sleep(0.5)
                    else:
                        self.wfile.write(body)
                except OSError:
                    pass  # the app did not wait for the rest

            def log_message(self, *_):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.server.block_on_close = False
        self.url = f"http://127.0.0.1:{self.server.server_port}/daily.xml"


class Clock:
    def __init__(self, start):
        self.time = start

    def forward(self, **values):
        self.time += timedelta(**values)


# Each test starts long after the one before, so that a pause after a failure in one never reaches the next.
STARTS = (datetime(2030, 1, 1, 12) + timedelta(days=30 * number) for number in itertools.count())


@pytest.fixture
def clock(monkeypatch):
    clock = Clock(next(STARTS))
    monkeypatch.setattr(rates, "now", lambda: clock.time)
    return clock


@pytest.fixture
def bank(monkeypatch):
    bank = Bank()
    threading.Thread(target=bank.server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
    monkeypatch.setenv("EXCHANGE_RATES_URL", bank.url)
    yield bank
    bank.may_answer.set()
    bank.server.shutdown()
    bank.server.server_close()


def latest():
    with SessionLocal() as db:
        return rates.latest_rates(db)


def _rows(site):
    return site.database.rows()["exchange_rates"]


# --- The request of the page ---


def test_a_student_gets_the_rates_and_nothing_else_of_the_source(site, bank, clock):
    response = site.owner.send("GET", RATES)
    assert response.status_code == 200, response.text
    assert response.json() == {"rates": answer(FIRST)}
    assert response.headers["Cache-Control"] == "no-store"
    assert set(site.app.held) == {0}, "a connection was still held as the response ended"


def test_the_source_learns_nothing_about_the_student(site, bank, clock):
    site.client.get(f"{RATES}?search={SECRET}", headers={**site.owner.headers, "Cookie": f"synthetic={SECRET}"})
    [asked] = bank.asked
    assert asked.startswith("/daily.xml\n")
    for private in (SECRET, "Bearer", "Authorization", "Cookie", "synthetic_owner"):
        assert private.lower() not in asked.lower()


@pytest.mark.parametrize("kind", ["missing", "quiz profile", "malformed"])
def test_the_rates_need_a_signed_in_account(site, bank, clock, kind):
    token = signed_token({"user_id": site.owner.id, "profile_id": site.owner.id, "type": "quiz_profile"}) if kind == "quiz profile" else "not-a-jwt"
    response = site.owner.send("GET", RATES, None, {} if kind == "missing" else {"Authorization": f"Bearer {token}"})
    assert response.status_code == 401
    assert bank.asked == []


def test_there_are_no_rates_when_the_source_is_off_or_cannot_be_reached(site, bank, clock, monkeypatch):
    monkeypatch.setenv("EXCHANGE_RATES_URL", "")
    assert site.owner.send("GET", RATES).json() == {"rates": {}}
    assert bank.asked == []
    clock.forward(hours=1)
    bank.server.shutdown()
    bank.server.server_close()
    monkeypatch.setenv("EXCHANGE_RATES_URL", bank.url)
    response = site.owner.send("GET", RATES)
    assert (response.status_code, response.json()) == (200, {"rates": {}})
    assert response.headers["Cache-Control"] == "no-store"


# --- How often the source is asked ---


def test_a_good_answer_is_kept_for_6_hours(site, bank, clock):
    assert latest() == answer(FIRST)
    bank.body = bank_file(LATER, "2026-12-31")
    clock.forward(hours=5, minutes=59)
    assert latest() == answer(FIRST)
    assert len(bank.asked) == 1
    clock.forward(minutes=2)
    for _ in range(2):
        assert latest() == answer(LATER, "2026-12-31"), "all of the new ones and none of the old ones"
    assert len(bank.asked) == 2
    assert len(_rows(site)) == 1


def test_the_rates_are_kept_in_the_database(site, bank, clock, monkeypatch):
    latest()
    assert len(_rows(site)) == 1
    assert SECRET not in str(_rows(site))
    monkeypatch.setenv("EXCHANGE_RATES_URL", "")
    assert latest() == answer(FIRST)
    with closing(sqlite3.connect(site.database.path)) as connection, connection:
        connection.execute("DELETE FROM exchange_rates")
    assert latest() == {}


def test_a_failure_keeps_the_stored_rates_and_waits_10_minutes(site, bank, clock):
    latest()
    bank.status = 500
    clock.forward(days=3)
    assert latest() == answer(FIRST), "however old they are"
    clock.forward(minutes=9)
    assert latest() == answer(FIRST)
    assert len(bank.asked) == 2
    bank.status, bank.body = 200, bank_file(LATER)
    clock.forward(minutes=2)
    assert latest() == answer(LATER)
    assert len(bank.asked) == 3


def test_a_failure_without_stored_rates_waits_too(site, bank, clock):
    bank.status = 500
    assert latest() == {}
    bank.status = 200
    clock.forward(minutes=9)
    assert latest() == {}
    assert len(bank.asked) == 1
    clock.forward(minutes=2)
    assert latest() == answer(FIRST)


def test_two_requests_at_once_ask_the_source_once(site, bank, clock):
    bank.may_answer.clear()
    with ThreadPoolExecutor(2) as pool:
        first = pool.submit(site.owner.send, "GET", RATES)
        try:
            assert bank.arrived.wait(timeout=10), "the source was not asked"
            second = pool.submit(site.other.send, "GET", RATES)
            time.sleep(0.5)  # enough to ask the source too
        finally:
            bank.may_answer.set()
        first, second = first.result(timeout=20), second.result(timeout=20)
    assert len(bank.asked) == 1
    assert (first.status_code, first.json()) == (200, {"rates": answer(FIRST)})
    # The contract leaves open whether the second one waits.
    assert second.status_code == 200
    assert second.json()["rates"] in ({}, answer(FIRST))


def test_a_source_that_is_too_slow_is_a_failure_after_5_seconds(site, bank, clock):
    bank.is_slow = True
    start = time.monotonic()
    assert latest() == {}
    assert time.monotonic() - start < 7


def test_a_source_that_is_too_slow_before_its_answer_starts_is_a_failure_too(site, bank, clock):
    """All other requests for the rates wait for it, and each of them holds a thread of the server."""
    bank.has_slow_headers = True
    start = time.monotonic()
    assert latest() == {}
    assert time.monotonic() - start < 7


# --- What a good answer is ---


@pytest.mark.parametrize("rate", ["0.0001", "100000"])
def test_the_smallest_and_the_largest_rate(site, bank, clock, rate):
    bank.body = bank_file({"HUF": rate})
    assert latest() == answer({"HUF": float(rate)})


BAD = {
    **{f"status {status}": (status, bank_file(FIRST)) for status in (302, 404, 500)},
    "too long": (200, bank_file(FIRST, comment=f"<!--{'x' * 110_000}-->")),
    "no XML": (200, SECRET),
    "nothing": (200, ""),
    "not complete": (200, bank_file(FIRST)[:-20]),
    "an encoding that does not exist": (200, bank_file(FIRST).replace("UTF-8", "synthetic")),
    "a document type": (200, bank_file(FIRST, before="<!DOCTYPE synthetic>")),
    "an entity": (200, bank_file(FIRST, before=f"<!DOCTYPE synthetic [<!ENTITY name '{SECRET}'>]>", comment="&name;")),
    "no day": (200, bank_file(FIRST, day=None)),
    "an impossible day": (200, bank_file(FIRST, day="2026-02-30")),
    "a day with other text": (200, bank_file(FIRST, day=SECRET)),
    "no known currency": (200, bank_file({"USD": 1.1})),
    "no currency": (200, bank_file({})),
    **{f"the rate {rate!r}": (200, bank_file({**FIRST, "SEK": rate})) for rate in ("0", "-1", "100000.1", "nan", "inf", "", SECRET)},
}


@pytest.mark.parametrize("name", BAD)
def test_anything_else_is_a_failure_as_a_whole(site, bank, clock, caplog, capfd, name):
    assert latest() == answer(FIRST)
    before = _rows(site)
    caplog.set_level(logging.DEBUG)
    caplog.clear()
    capfd.readouterr()
    bank.status, bank.body = BAD[name]
    clock.forward(hours=7)
    response = site.owner.send("GET", RATES)
    assert (response.status_code, response.json()) == (200, {"rates": answer(FIRST)})
    assert len(bank.asked) == 2
    assert _rows(site) == before
    logged = " ".join(f"{record.getMessage()} {vars(record)}" for record in caplog.records) + "".join(capfd.readouterr())
    assert SECRET not in logged

"""Claiming a package succeeds even when a drawn invoice number is already taken (INV-1).

Everything goes through the HTTP API on a temporary database. The tests do not depend on how
numbers are made unique: the first `random.randint` of every claim repeats, and later draws in
the same claim vary, so both a larger random space and a retry can pass.
"""
import random
import re
import time
from datetime import datetime, timezone

import pytest
from sqlalchemy import event

from app.core.security import create_access_token
from app.db.database import InvoiceDB, SessionLocal, StudentProfileDB
from tests.core.synthetic_backend import ObservedApp, temporary_database

REPEATED = 4242
NUMBER = re.compile(r"INV-(\d{8})-[A-Z0-9]+")


def _utc_day():
    return datetime.now(timezone.utc).strftime("%Y%m%d")


class Shop:
    def __init__(self, database, monkeypatch):
        self.client = ObservedApp(database).client()
        self.database_errors = []  # shown when a claim fails, to name the cause
        self._first_draw, self._later_draws = True, 0
        monkeypatch.setattr(random, "randint", self._randint)

        @event.listens_for(database.engine, "handle_error")
        def record(context):
            self.database_errors.append(str(context.original_exception))

    def _randint(self, low, high):
        if self._first_draw:
            self._first_draw = False
            return min(max(REPEATED, low), high)
        self._later_draws += 1
        return low + self._later_draws % (high - low + 1)

    def student(self, name):
        with SessionLocal() as db:
            profile = StudentProfileDB(username=name, email=f"{name}@example.com", name="Synthetic", package_tier="free")
            db.add(profile)
            db.commit()
            return profile.id

    def _headers(self, student):
        return {"Authorization": f"Bearer {create_access_token({'user_id': student})}"}

    def claim(self, student, tier="application_prep"):
        """Claim a package, check the number's format and UTC date, and return the number."""
        self._first_draw = True
        before = _utc_day()
        response = self.client.post(
            "/api/user/claim-package", json={"package_tier": tier}, headers=self._headers(student))
        after = _utc_day()
        assert response.status_code == 200, f"{response.text}; database errors: {self.database_errors}"
        number = response.json()["invoice_number"]
        match = NUMBER.fullmatch(number)
        assert match, number
        assert match[1] in {before, after}
        return number

    def invoices(self, student):
        response = self.client.get("/api/user/invoices", headers=self._headers(student))
        assert response.status_code == 200, response.text
        return response.json()["invoices"]

    def numbers(self, student):
        return [invoice["invoice_number"] for invoice in self.invoices(student)]


def _stored_tier(student):
    with SessionLocal() as db:
        return db.get(StudentProfileDB, student).package_tier


def _stored_invoices(student):
    with SessionLocal() as db:
        rows = db.query(InvoiceDB).filter(InvoiceDB.student_profile_id == student).order_by(InvoiceDB.id)
        return [{column.name: getattr(row, column.name) for column in InvoiceDB.__table__.columns} for row in rows]


def _store_old_invoice(student, number):
    with SessionLocal() as db:
        db.add(InvoiceDB(
            student_profile_id=student, invoice_number=number, package_tier="decision_clarity",
            package_name="Decision & Clarity", amount=36.30, currency="EUR", status="paid",
            created_at="2026-01-02T03:04:05",
        ))
        db.commit()


@pytest.fixture
def shop(tmp_path, monkeypatch):
    with temporary_database(tmp_path / "invoices.db") as database:
        yield Shop(database, monkeypatch)


# --- Collisions ---


def test_two_students_who_draw_the_same_number_both_get_their_package(shop):
    first, second = shop.student("synthetic_first"), shop.student("synthetic_second")
    numbers = [shop.claim(first), shop.claim(second)]
    assert numbers[0] != numbers[1]
    for student, number in zip((first, second), numbers):
        assert _stored_tier(student) == "application_prep"
        assert [invoice["invoice_number"] for invoice in _stored_invoices(student)] == [number]
        assert shop.numbers(student) == [number]


def test_one_student_who_draws_the_same_number_twice_gets_both_packages(shop):
    student = shop.student("synthetic_first")
    numbers = [shop.claim(student, "decision_clarity"), shop.claim(student, "application_prep")]
    assert numbers[0] != numbers[1]
    assert _stored_tier(student) == "application_prep"
    assert [invoice["invoice_number"] for invoice in _stored_invoices(student)] == numbers


def test_a_number_stored_in_the_old_format_does_not_block_a_claim(shop):
    earlier, student = shop.student("synthetic_earlier"), shop.student("synthetic_first")
    old_number = f"INV-{_utc_day()}-{REPEATED}"
    _store_old_invoice(earlier, old_number)
    before = _stored_invoices(earlier)

    number = shop.claim(student)
    assert number != old_number
    assert _stored_tier(student) == "application_prep"
    assert shop.numbers(student) == [number]
    assert _stored_invoices(earlier) == before
    assert shop.numbers(earlier) == [old_number]


# --- Regression guards: these pass before the fix too ---


def test_old_invoices_are_unchanged_and_still_listed_after_a_new_claim(shop):
    student = shop.student("synthetic_first")
    _store_old_invoice(student, "INV-20260102-1234")
    before = _stored_invoices(student)

    number = shop.claim(student)
    assert _stored_invoices(student)[:1] == before
    assert shop.numbers(student) == [number, "INV-20260102-1234"]
    assert shop.invoices(student)[1] == {
        "id": "INV-20260102-1234", "invoice_number": "INV-20260102-1234", "date": "2026-01-02T03:04:05",
        "package": "Decision & Clarity", "package_tier": "decision_clarity", "amount": 36.30,
        "currency": "EUR", "status": "paid",
    }


@pytest.mark.skipif(not hasattr(time, "tzset"), reason="the time zone of a process cannot be changed on Windows")
def test_the_date_in_the_number_is_the_utc_date(shop, monkeypatch):
    # POSIX signs are inverted: UTC-14 is 14 hours ahead. One of the two always has another date than UTC.
    zone = "UTC-14" if datetime.now(timezone.utc).hour >= 12 else "UTC+12"
    with monkeypatch.context() as patch:
        patch.setenv("TZ", zone)
        time.tzset()
        try:
            assert datetime.now().strftime("%Y%m%d") != _utc_day()
            shop.claim(shop.student("synthetic_first"))  # checks the date
        finally:
            patch.undo()
            time.tzset()

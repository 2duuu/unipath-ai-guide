"""How early the student wants to be reminded (APPLY-2).

Contract: "How early" in docs/decisions/0022-reminders-and-google-calendar.md, on top of 0021.
Everything goes through the HTTP API. Older databases: test_application_tables.py. Failures of
the database: test_internal_errors.py.
"""
import logging
from datetime import timedelta

import pytest

from app.core import security
from app.db.database import SessionLocal, StudentProfileDB
from tests.core.quiz_profile_tokens import signed_token
from tests.core.test_applications import APPLICATIONS, NOT_INCLUDED, SECRET, SHORT, Student, site  # noqa: F401

SETTINGS = "/api/application-settings"


def _choose(student, days):
    response = student.send("PUT", SETTINGS, {"reminder_days": days})
    assert (response.status_code, response.json()) == (200, {"reminder_days": days})
    assert type(response.json()["reminder_days"]) is int
    return response


def _days(student):
    response = student.send("GET", APPLICATIONS)
    assert response.status_code == 200, response.text
    assert set(response.json()) - {"letters", "recommendations"} == {"can_edit", "applications", "dates", "documents", "reminder_days"}  # test_letters.py, test_recommendations.py
    assert type(response.json()["reminder_days"]) is int
    return response.json()["reminder_days"]


@pytest.mark.parametrize("package", ["free", "application_prep"])
def test_it_is_7_until_the_student_chooses(site, package):
    assert _days(Student(site.client, "synthetic_new", package)) == 7


def test_each_choice_is_kept_and_changes_nothing_else(site):
    owner = site.owner
    owner.add_date(application_id=owner.apply()["id"])
    before = owner.overview()
    for days in (3, 1, 7, 7, 1):
        _choose(owner, days)
        assert _days(owner) == days
    assert owner.overview() == before


def test_every_account_has_its_own(site):
    _choose(site.owner, 1)
    assert (_days(site.owner), _days(site.other)) == (1, 7)
    _choose(site.other, 3)
    assert (_days(site.owner), _days(site.other)) == (1, 3)


def test_it_is_kept_after_a_new_sign_in(site):
    account = {"username": "synthetic_again", "password": "synthetic-pass-1"}
    registered = site.client.post("/api/auth/register", json={**account, "email": "again@example.com"})
    assert registered.status_code in (200, 201), registered.text
    headers = {"Authorization": f"Bearer {registered.json()['access_token']}"}
    claimed = site.client.post("/api/user/claim-package", json={"package_tier": "application_prep"}, headers=headers)
    assert claimed.status_code == 200, claimed.text
    assert site.client.put(SETTINGS, json={"reminder_days": 1}, headers=headers).status_code == 200

    again = site.client.post("/api/auth/login", json=account)
    headers = {"Authorization": f"Bearer {again.json()['access_token']}"}
    assert site.client.get(APPLICATIONS, headers=headers).json()["reminder_days"] == 1


# --- Refused ---


@pytest.mark.parametrize("value", [
    0, 2, 4, 14, -1, -7, 10**30, 7.0, 3.5, True, False, "7", "", SECRET, None, [7], {"days": 7},
], **SHORT)
def test_only_the_numbers_7_3_and_1_are_accepted(site, value):
    _choose(site.owner, 3)
    response = site.owner.send("PUT", SETTINGS, {"reminder_days": value})
    assert response.status_code == 422, response.text
    assert SECRET not in response.text
    assert _days(site.owner) == 3


@pytest.mark.parametrize("content", [
    "{}", f'{{"days": "{SECRET}"}}', f'{{"reminder_days": 1, "note": "{SECRET}"}}', '{"reminder_days": 1, "id": 1}',
    '{"reminder_days": 1, "student_profile_id": 1}', "1", "[1]", "null", f'"{SECRET}"', f'{{"reminder_days": 1, {SECRET}', "",
], **SHORT)
def test_other_bodies_are_refused(site, content):
    _choose(site.owner, 3)
    headers = {"Content-Type": "application/json", **site.owner.headers}
    response = site.client.put(SETTINGS, content=content, headers=headers)
    assert response.status_code == 422, response.text
    assert SECRET not in response.text
    assert _days(site.owner) == 3


@pytest.mark.parametrize("kind", ["missing", "quiz profile", "refresh", "expired", "malformed"])
def test_it_needs_an_access_token(site, kind):
    _choose(site.owner, 3)
    claims = {"user_id": site.owner.id, "profile_id": site.owner.id}
    token = {
        "missing": lambda: None,
        "quiz profile": lambda: signed_token({**claims, "type": "quiz_profile"}),
        "refresh": lambda: security.create_refresh_token(claims),
        "expired": lambda: security.create_access_token(claims, timedelta(minutes=-5)),
        "malformed": lambda: "not-a-jwt",
    }[kind]()
    headers = {} if token is None else {"Authorization": f"Bearer {token}"}
    assert site.owner.send("PUT", SETTINGS, {"reminder_days": 1}, headers).status_code == 401
    assert _days(site.owner) == 3


def test_a_deleted_account_is_signed_out(site):
    ghost = Student(site.client, "synthetic_ghost")
    with SessionLocal() as db:
        db.delete(db.get(StudentProfileDB, ghost.id))
        db.commit()
    assert ghost.send("PUT", SETTINGS, {"reminder_days": 1}).status_code == 401


@pytest.mark.parametrize("package, included", [
    (None, False), ("free", False), ("decision_clarity", False), ("synthetic_unknown", False),
    ("application_prep", True), ("guided_support", True),
])
def test_the_package_decides_who_can_choose(site, package, included):
    _choose(site.owner, 3)
    site.owner.set_package(package)
    assert _days(site.owner) == 3  # reading always works
    response = site.owner.send("PUT", SETTINGS, {"reminder_days": 1})
    expected = (200, {"reminder_days": 1}) if included else (403, NOT_INCLUDED)
    assert (response.status_code, response.json()) == expected
    assert _days(site.owner) == (1 if included else 3)


# --- Privacy ---


def test_answers_are_not_cached(site):
    answers = [_choose(site.owner, 3), site.owner.send("GET", APPLICATIONS)]
    site.owner.set_package("free")
    answers.append(site.owner.send("PUT", SETTINGS, {"reminder_days": 1}))
    assert [answer.status_code for answer in answers] == [200, 200, 403]
    assert [answer.headers.get("Cache-Control") for answer in answers] == ["no-store"] * 3


def test_nothing_private_is_in_errors_or_logs(site, caplog, capfd):
    caplog.set_level(logging.DEBUG)
    caplog.clear()
    capfd.readouterr()
    site.app.held.clear()
    owner = site.owner
    _choose(owner, 3)
    refused = [
        owner.send("PUT", SETTINGS, {"reminder_days": SECRET}),
        owner.send("PUT", SETTINGS, {"reminder_days": 3, "note": SECRET}),
        owner.send("PUT", SETTINGS, {"reminder_days": 3}, headers={}),
    ]
    owner.set_package("free")
    refused.append(owner.send("PUT", SETTINGS, {"reminder_days": 1}))
    assert [answer.status_code for answer in refused] == [422, 422, 401, 403]
    assert [answer.text for answer in refused if SECRET in answer.text] == []

    assert set(site.app.held) == {0}, "a connection was still held as a response ended"
    logged = " ".join(f"{record.getMessage()} {vars(record)}" for record in caplog.records)
    logged += "".join(capfd.readouterr())
    assert [value for value in (SECRET, "synthetic_owner", "eyJ") if value in logged] == []

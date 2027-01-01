"""How many files a student can make of the cost calculator's estimates (COST-1).

Contract: "Limits" in docs/decisions/0036-cost-calculator.md. Everything goes through the HTTP API. The files themselves are made in the browser
(frontend/src/pages/Costs.files.test.tsx). All keys are synthetic. Failures of the database: test_internal_errors.py.
"""
import json
import uuid
from concurrent.futures import ThreadPoolExecutor, wait
from pathlib import Path

import pytest
from sqlalchemy import event

from app.core import packages
from tests.core.quiz_profile_tokens import signed_token
from tests.core.test_application_tables import (  # noqa: F401
    APPLICATION_TABLES, DOCUMENT_TABLES, EARLIER_TABLES, SIGNED_IN, _earlier_data, _remove_later_parts, backend,
)
from tests.core.test_applications import NOT_INCLUDED, SECRET, SHORT, _assert_now, _result, site  # noqa: F401
from tests.core.test_cost_estimates import ESTIMATES, FULL, LIMITS, READ, WRITE, _costs, _create, _tables, content

EXPORTS, TABLE = "/api/costs/exports", "student_cost_exports"
TEXTS = Path(__file__).resolve().parents[3] / "frontend" / "src" / "lib" / "costLimits.json"


def _key(number):
    return f"synthetic-key-{number}"


def _send(student, key, format="pdf"):
    return student.send("POST", EXPORTS, {"format": format, "key": key})


def _export(student, *numbers):
    """Exports with these keys; the last answer."""
    for number in numbers:
        response = _send(student, _key(number))
        assert response.status_code == 200, response.text
    return response.json()


def _used(student):
    costs = _costs(student)
    return costs["exports_used"], costs["limits"]["exports"]


def test_the_limits_are_those_of_the_contract_and_the_same_for_the_texts():
    assert {packages.PackageTier(tier).value: limits for tier, limits in packages.COST_LIMITS.items()} == LIMITS
    assert json.loads(TEXTS.read_text(encoding="utf-8")) == LIMITS


# --- Counting ---


@pytest.mark.parametrize("package, limit", [("decision_clarity", 3), ("application_prep", 10)])
def test_each_file_is_one_export_until_none_is_left(site, package, limit):
    site.owner.set_package(package)
    for used in range(1, limit + 1):
        assert _result(_send(site.owner, _key(used), ("pdf", "xlsx")[used % 2])) == (200, {"used": used, "limit": limit})
    assert _send(site.owner, _key("more")).status_code == 409
    assert _used(site.owner) == (limit, limit)
    assert _used(site.other)[0] == 0


def test_the_highest_package_has_no_limit(site):
    site.owner.set_package("guided_support")
    assert _export(site.owner, *range(11)) == {"used": 11, "limit": None}
    assert _used(site.owner) == (11, None)


def test_the_same_key_counts_once_also_when_nothing_is_left(site):
    site.owner.set_package("decision_clarity")
    assert _export(site.owner, 1, 1) == {"used": 1, "limit": 3}
    _export(site.owner, 2, 3)
    assert _export(site.owner, 1) == {"used": 3, "limit": 3}
    assert _send(site.owner, _key(4)).status_code == 409
    assert _export(site.other, 1)["used"] == 1, "the key of another account"


def test_exports_count_over_all_packages(site):
    site.owner.set_package("decision_clarity")
    _export(site.owner, 1, 2, 3)
    site.owner.set_package("application_prep")
    assert _export(site.owner, 4, 5) == {"used": 5, "limit": 10}
    site.owner.set_package("decision_clarity")
    assert _used(site.owner) == (5, 3)
    assert _send(site.owner, _key(6)).status_code == 409
    assert _export(site.owner, 5) == {"used": 5, "limit": 3}


def test_deleting_estimates_gives_no_export_back(site):
    saved = _create(site.owner)
    _export(site.owner, 1, 2)
    assert site.owner.send("DELETE", f"{ESTIMATES}/{saved['id']}").status_code == 200
    assert site.owner.send("DELETE", ESTIMATES).status_code == 200
    assert _used(site.owner)[0] == 2


@pytest.mark.parametrize("second, answers", [(3, [200, 200]), (4, [200, 409])], ids=["the same key", "another key"])
def test_two_requests_at_once_never_pass_the_limit(site, second, answers):
    """The second request arrives just before the first one writes, after it may have counted the exports."""
    site.owner.set_package("decision_clarity")
    _export(site.owner, 1, 2)
    with ThreadPoolExecutor(1) as pool:
        others = []

        def interrupt(statement):
            if not others and statement.lstrip().split()[0].upper() in ("INSERT", "UPDATE", "REPLACE"):
                others.append(pool.submit(_send, site.owner, _key(second)))
                wait(others, timeout=1)  # a server that locks first lets it wait

        site.database.fail_on = interrupt
        first = _send(site.owner, _key(3))
        assert others, "the first request wrote nothing"
        found = [first, others[0].result(timeout=30)]
    site.database.fail_on = None
    assert sorted(answer.status_code for answer in found) == answers
    assert _used(site.owner) == (3, 3)


# --- Who and what ---


def test_exports_need_a_signed_in_account(site):
    quiz_profile = signed_token({"user_id": site.owner.id, "profile_id": site.owner.id, "type": "quiz_profile"})
    for headers in ({}, {"Authorization": "Bearer not-a-jwt"}, {"Authorization": f"Bearer {quiz_profile}"}):
        assert site.owner.send("POST", EXPORTS, {"format": "pdf", "key": _key(1)}, headers).status_code == 401
    assert _used(site.owner)[0] == 0


def test_exports_need_the_package(site):
    _export(site.owner, 1)
    site.owner.set_package("free")
    for number in (1, 2):
        assert _result(_send(site.owner, _key(number))) == (403, NOT_INCLUDED)
    assert _used(site.owner) == (1, 0)


def test_a_key_has_8_to_64_letters_digits_and_hyphens(site):
    keys = ["a" * 8, "Z9-" * 21 + "x", str(uuid.uuid4())]
    for used, key in enumerate(keys, 1):
        assert _result(_send(site.owner, key)) == (200, {"used": used, "limit": 10})


@pytest.mark.parametrize("change", [
    *({"key": key} for key in ("a" * 7, "a" * 65, "", "synthetic key", "synthetic_key", "synthetic-key\n", "ș" * 8, "١" * 8, None, 12345678)),
    *({"format": format} for format in ("csv", "PDF", "", None, 1)),
    {"synthetic": SECRET}, {"content": content(university=SECRET)},
], **SHORT)
def test_any_other_request_is_refused_and_not_counted(site, change):
    response = site.owner.send("POST", EXPORTS, {"format": "pdf", "key": _key(1), **change})
    assert response.status_code == 422, response.text
    assert SECRET not in response.text
    assert _used(site.owner)[0] == 0


@pytest.mark.parametrize("body", [{}, {"format": "pdf"}, {"key": _key(1)}, []], **SHORT)
def test_both_fields_must_be_there(site, body):
    assert site.owner.send("POST", EXPORTS, body).status_code == 422
    assert _used(site.owner)[0] == 0


# --- Privacy ---


def test_answers_are_not_cached(site):
    site.owner.set_package("decision_clarity")
    answers = [_send(site.owner, _key(number)) for number in range(4)]
    site.owner.set_package("free")
    answers.append(_send(site.owner, _key(0)))
    assert [answer.status_code for answer in answers] == [200, 200, 200, 409, 403]
    assert [answer.headers.get("Cache-Control") for answer in answers] == ["no-store"] * len(answers)


def test_only_the_account_the_format_the_key_and_the_time_are_stored(site):
    _create(site.owner, FULL)
    before = site.database.rows()
    _export(site.owner, 1)
    after = site.database.rows()
    [row] = after.pop(TABLE)
    assert before.pop(TABLE) == []
    assert after == before
    assert {site.owner.id, "pdf", _key(1)} <= set(row)
    [time] = [value for value in row if isinstance(value, str) and value not in ("pdf", _key(1))]
    _assert_now(time)
    assert len(row) <= 5, "with an ID of its own"


# --- Databases from before ---


def test_an_existing_database_gets_the_table_and_keeps_everything_else(backend):
    backend.start_ok()
    backend.start_ok(WRITE)
    tables = (*EARLIER_TABLES, *APPLICATION_TABLES, *DOCUMENT_TABLES, "student_cost_estimates")
    _remove_later_parts(backend.database, tables)
    before = _earlier_data(backend.database, tables)
    assert backend.start_ok(READ)["exports_used"] == 0
    assert TABLE in _tables(backend.database)
    backend.start_ok(SIGNED_IN + f"""
response = client.post("{EXPORTS}", json={{"format": "xlsx", "key": "{_key(1)}"}}, headers=headers)
assert response.status_code == 200, response.status_code
""")
    assert backend.start_ok(READ)["exports_used"] == 1
    assert _earlier_data(backend.database, tables) == before


# --- Two requests at once ---


@pytest.mark.parametrize("kind", ["estimates", "exports"])
def test_the_limit_holds_when_the_second_request_comes_before_the_first_is_stored(site, kind):
    """The first has written its row but not committed it. SQLite lets the second wait; PostgreSQL does not by itself
    (docs/decisions/0038-hosting-on-free-plans.md: every endpoint behaves the same)."""
    site.owner.set_package("decision_clarity")

    def add(name):
        return _send(site.owner, _key(name)) if kind == "exports" else site.owner.send("POST", ESTIMATES, {"content": content(program=f"{name}")})

    assert [add(number).status_code for number in range(2)] == [200 if kind == "exports" else 201] * 2
    others = []
    with ThreadPoolExecutor(1) as pool:
        def interrupt(_connection):
            if not others:
                others.append(None)
                others[0] = pool.submit(add, "second")
                wait(others, timeout=1)  # a server that locks first lets it wait

        event.listen(site.database.engine, "commit", interrupt)
        first = add("first")
        event.remove(site.database.engine, "commit", interrupt)
        assert others, "the first request stored nothing"
        found = [first.status_code, others[0].result(timeout=30).status_code]
    assert sorted(found)[1] == 409, found
    costs = _costs(site.owner)
    assert (len(costs["estimates"]) if kind == "estimates" else costs["exports_used"]) == 3

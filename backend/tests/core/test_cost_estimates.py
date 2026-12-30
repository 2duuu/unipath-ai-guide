"""The saved estimates of the cost calculator (COST-1).

Contract: "The service" and "API" in docs/decisions/0036-cost-calculator.md, on top of 0021 and 0028.
Everything goes through the HTTP API. All texts and amounts are synthetic. The invented costs themselves: test_sample_costs.py.
The files that a student makes of an estimate: test_cost_exports.py. The exchange rates: test_exchange_rates.py. Failures of the database: test_internal_errors.py.
"""
import json
import logging
import sqlite3
from concurrent.futures import ThreadPoolExecutor, wait
from contextlib import closing
from copy import deepcopy

import pytest

from app.costs import records
from tests.core.quiz_profile_tokens import signed_token
from tests.core.test_application_tables import (  # noqa: F401
    APPLICATION_TABLES, DOCUMENT_TABLES, EARLIER_TABLES, SIGNED_IN, _earlier_data, _remove_later_parts, backend,
)
from tests.core.test_applications import (  # noqa: F401
    CONTROL, NOT_INCLUDED, NOT_TEXT, SECRET, SHORT, Student, _assert_now, _result, site,
)

COSTS, ESTIMATES = "/api/costs", "/api/costs/estimates"
# How many estimates and exports each package has room for. None is no limit.
LIMITS = {
    "free": {"estimates": 0, "exports": 0}, "decision_clarity": {"estimates": 3, "exports": 3},
    "application_prep": {"estimates": 10, "exports": 10}, "guided_support": {"estimates": None, "exports": None},
}
NO_TEST_DATA = {"universities": [], "records": []}
CURRENCIES = ["EUR", "RON", "GBP", "CHF", "SEK", "DKK", "NOK", "PLN", "CZK", "HUF", "ISK"]
FREQUENCIES = ["once", "month", "semester", "year", "trip"]
# The frequencies of each cost, and where it is in the content.
BY_HOME = {
    "rent": ["month"], "utilities": ["month"], "deposit": ["once"], "food": ["month"], "transport": ["month", "semester", "year"],
}
EVERYWHERE = {
    "arrival_travel": ["once"], "arrival_stay": ["once"], "travel_home": ["trip"], "tuition": ["year", "semester"], "university_deposit": ["once"], "entry_fees": ["once"],
    "service_fees": ["semester", "year"], "materials": ["year", "semester"], "insurance": ["month", "year"],
    "official_costs": ["year", "month", "once"], "personal": ["month"],
}
ALLOWED = {**BY_HOME, **EVERYWHERE}
NO_SCHOLARSHIP = {"amount": None, "currency": "EUR", "frequency": "month"}
every_cost = pytest.mark.parametrize("name", ALLOWED)


def cost(name=None, **values):
    frequency = ALLOWED[name][0] if name else "year"
    return {"state": "unknown", "amount": None, "currency": "EUR", "frequency": frequency, "months": None, "refundable": None, **values}


def paid(name=None, amount=100, **values):
    return cost(name, state="amount", amount=amount, **values)


def content(**values):
    """A new estimate, with these values instead of its own."""
    home = {name: cost(name) for name in BY_HOME}
    return {
        "university": "", "program": "", "test_university": None, "country": None, "housing": "campus", "study_months": 10, "semesters": 2,
        "trips": None, "homes": {"campus": home, "off_campus": home, "home": {name: home[name] for name in ("food", "transport")}},
        "costs": {**{name: cost(name) for name in EVERYWHERE}, "arrival_stay": cost("arrival_stay", state="not_paid")}, "extras": [], "currency": "EUR",
        "years": 3, "scholarship": NO_SCHOLARSHIP, **values,
    }


def with_cost(name, value, housing="campus"):
    """The content with this cost."""
    changed = deepcopy(content())
    (changed["homes"][housing] if name in BY_HOME else changed["costs"])[name] = value
    return changed


def with_extra(value=None, **values):
    return content(extras=[{"name": "Synthetic fee", "from": None, "cost": paid() if value is None else value, **values}])


FULL = {
    **with_cost("rent", paid("rent", 650, months=12)), "university": "  Știință și Ł & <b>", "program": "Synthetic 漢字", "country": "DE",
    "housing": "off_campus", "study_months": 9, "semesters": 3, "trips": 0,
    "extras": [
        {"name": "Radio", "from": "DE/broadcasting", "cost": paid(amount=18.36, frequency="month")}, {"name": "", "from": None, "cost": cost()},
    ],
    "currency": "RON", "years": 5, "scholarship": {"amount": 150.5, "currency": "SEK", "frequency": "semester"},
}
# What an estimate had before the student could choose the currency of the totals.
TYPED_RATES = {"SEK": {"per_euro": 11.5, "date": "2026-12-30"}}


@pytest.fixture(autouse=True)
def without_test_data(monkeypatch):
    monkeypatch.delenv("COST_SAMPLE_DATA", raising=False)
    monkeypatch.delenv("APP_ENV", raising=False)


def _post(student, value):
    return student.send("POST", ESTIMATES, {"content": value})


def _create(student, value=None):
    response = _post(student, content() if value is None else value)
    assert response.status_code == 201, response.text
    return response.json()


def _put(student, estimate, value, revision=None):
    return student.send("PUT", f"{ESTIMATES}/{estimate['id']}", {"content": value, "revision": revision or estimate["revision"]})


def _change(student, estimate, value, revision=None):
    response = _put(student, estimate, value, revision)
    assert response.status_code == 200, response.text
    return response.json()


def _costs(student):
    response = student.send("GET", COSTS)
    assert response.status_code == 200, response.text
    assert set(response.json()) == {"can_edit", "limits", "exports_used", "estimates", "test_data"}
    return response.json()


def _estimates(student):
    return _costs(student)["estimates"]


# --- Saving and reading ---


def test_a_new_account_has_no_estimate(site):
    assert _costs(site.owner) == {
        "can_edit": True, "limits": LIMITS["application_prep"], "exports_used": 0, "estimates": [], "test_data": NO_TEST_DATA,
    }


@pytest.mark.parametrize("value", [content(), FULL], ids=["empty", "full"])
def test_an_estimate_is_kept_exactly_as_it_was_sent(site, value):
    saved = _create(site.owner, value)
    assert set(saved) == {"id", "content", "revision", "saved_at"}
    assert isinstance(saved["id"], int) and isinstance(saved["revision"], str) and saved["revision"]
    assert saved["content"] == value
    assert saved["saved_at"].endswith("Z")
    _assert_now(saved["saved_at"])
    assert _estimates(site.owner) == [saved]


def test_estimates_are_listed_by_id_and_changed_one_by_one(site):
    saved = [_create(site.owner, content(program=name)) for name in ("Z", "A", "M")]
    assert [each["id"] for each in saved] == sorted({each["id"] for each in saved})
    changed = _change(site.owner, saved[0], FULL)
    assert (changed["id"], changed["content"]) == (saved[0]["id"], FULL)
    assert changed["revision"] != saved[0]["revision"]
    assert _estimates(site.owner) == [changed, *saved[1:]]


def _saved_before(site, missing):
    """An estimate in the database as it was saved before it had these fields and costs. The student typed the rates before choosing the currency."""
    old = deepcopy(FULL)
    for name in missing:
        del (old if name in old else old["costs"])[name]
    if "currency" in missing:
        old["rates"] = TYPED_RATES
    with closing(sqlite3.connect(site.database.path)) as connection, connection:
        connection.execute(
            "INSERT INTO student_cost_estimates (student_profile_id, content, revision, saved_at) VALUES (?, ?, 'old-revision', '2026-12-30T10:00:00Z')",
            (site.owner.id, json.dumps(old)))


BEFORE_PERIOD = ("years", "scholarship")
from_before = pytest.mark.parametrize("missing", [
    (*BEFORE_PERIOD, "currency", "arrival_travel", "arrival_stay"), (*BEFORE_PERIOD, "currency"), BEFORE_PERIOD,
], ids=["before the trip there", "before the choice of the currency", "before the period and the scholarship"])


@from_before
def test_an_earlier_estimate_opens_with_the_defaults_of_what_is_new(site, missing):
    _saved_before(site, missing)
    [found] = _estimates(site.owner)
    assert found["content"]["costs"]["arrival_travel"] == cost(state="unknown", frequency="once")
    assert found["content"]["costs"]["arrival_stay"] == cost(state="not_paid", frequency="once")
    assert found["content"] == {
        **FULL, "currency": "EUR" if "currency" in missing else "RON", "years": 3, "scholarship": NO_SCHOLARSHIP,
    }, "without the typed rates, and nothing else is different"
    assert (found["revision"], found["saved_at"]) == ("old-revision", "2026-12-30T10:00:00Z")
    assert _estimates(site.owner) == [found]


@from_before
def test_an_earlier_estimate_can_be_saved_again(site, missing):
    _saved_before(site, missing)
    [found] = _estimates(site.owner)
    changed = deepcopy(found["content"])
    changed["costs"]["arrival_travel"] = paid("arrival_travel", 220)
    changed.update(currency="SEK", years=4, scholarship={"amount": 100, "currency": "RON", "frequency": "year"})
    assert _put(site.owner, found, changed, "unknown").status_code == 409
    assert _put(site.owner, found, found["content"], "unknown").status_code == 200, "the same content is no conflict"
    [found] = _estimates(site.owner)
    saved = _change(site.owner, found, changed)
    assert saved["content"] == changed
    assert saved["revision"] != found["revision"]
    assert _estimates(site.owner) == [saved]
    assert "per_euro" not in str(site.database.rows()["student_cost_estimates"])


@pytest.mark.parametrize("package, limit", [("decision_clarity", 3), ("application_prep", 10)])
def test_an_account_has_as_many_estimates_as_its_package_allows(site, package, limit):
    site.owner.set_package(package)
    saved = [_create(site.owner) for _ in range(limit)]
    assert _post(site.owner, content()).status_code == 409
    assert _estimates(site.owner) == saved
    _change(site.owner, saved[-1], FULL)
    _create(site.other)  # each account has its own
    assert site.owner.send("DELETE", f"{ESTIMATES}/{saved[0]['id']}").status_code == 200
    _create(site.owner)
    assert _post(site.owner, content()).status_code == 409


@pytest.mark.parametrize("kept, answers", [(2, [201, 409]), (1, [201, 201])])
def test_two_new_estimates_at_once_never_pass_the_limit(site, kept, answers):
    """The second request arrives just before the first one writes, after it may have counted the estimates."""
    site.owner.set_package("decision_clarity")
    for _ in range(kept):
        _create(site.owner)
    with ThreadPoolExecutor(1) as pool:
        others = []

        def interrupt(statement):
            if not others and statement.lstrip().split()[0].upper() in ("INSERT", "UPDATE", "REPLACE"):
                others.append(pool.submit(_post, site.owner, content(program="second")))
                wait(others, timeout=1)  # a server that locks first lets it wait

        site.database.fail_on = interrupt
        first = _post(site.owner, content(program="first"))
        assert others, "the first request wrote nothing"
        found = [first, others[0].result(timeout=30)]
    site.database.fail_on = None
    assert sorted(answer.status_code for answer in found) == answers
    assert len(_estimates(site.owner)) == 3


def test_the_highest_package_has_no_limit(site):
    site.owner.set_package("guided_support")
    saved = [_create(site.owner) for _ in range(21)]
    assert _estimates(site.owner) == saved


def test_a_lower_package_keeps_every_estimate_and_only_a_new_one_needs_room(site):
    saved = [_create(site.owner) for _ in range(5)]
    site.owner.set_package("decision_clarity")
    assert _estimates(site.owner) == saved
    changed = _change(site.owner, saved[4], FULL)
    for estimate in saved[:3]:  # 5, 4 and 3 are left
        assert _post(site.owner, content()).status_code == 409
        assert site.owner.send("DELETE", f"{ESTIMATES}/{estimate['id']}").status_code == 200
    new = _create(site.owner)
    assert _estimates(site.owner) == [saved[3], changed, new]


# --- Revisions ---


def test_another_revision_is_a_conflict_and_changes_nothing(site):
    old = _create(site.owner, content(program="First"))
    new = _change(site.owner, old, content(program="Second"))
    for revision in (old["revision"], _create(site.owner)["revision"], "unknown"):
        before = _estimates(site.owner)
        assert _put(site.owner, old, content(program="Third"), revision).status_code == 409
        assert _estimates(site.owner) == before
    # The same content again gets the saved answer: an earlier answer may have got lost.
    assert _change(site.owner, old, content(program="Second"), old["revision"]) == new


def test_only_one_of_two_saves_from_the_same_revision_wins(site):
    """The second save arrives just before the first one writes, after it may have checked the revision."""
    saved = _create(site.owner)
    contents = {name: content(program=name) for name in ("first", "second")}
    with ThreadPoolExecutor(1) as pool:
        second = []

        def interrupt(statement):
            if not second and statement.lstrip().split()[0].upper() in ("INSERT", "UPDATE", "DELETE", "REPLACE"):
                second.append(pool.submit(_put, site.owner, saved, contents["second"]))
                wait(second, timeout=1)  # a server that locks first lets it wait

        site.database.fail_on = interrupt
        first = _put(site.owner, saved, contents["first"])
        assert second, "the first save wrote nothing"
        answers = {"first": first, "second": second[0].result(timeout=30)}
    site.database.fail_on = None
    assert sorted(answer.status_code for answer in answers.values()) == [200, 409]
    [winner] = [answer.json() for answer in answers.values() if answer.status_code == 200]
    assert _estimates(site.owner) == [winner]


# --- Deleting ---


def test_deleting_one_estimate_deletes_only_that_one(site):
    deleted, kept = _create(site.owner, content(university=SECRET)), _create(site.owner)
    url = f"{ESTIMATES}/{deleted['id']}"
    assert _result(site.owner.send("DELETE", url)) == (200, {"deleted": True})
    assert _estimates(site.owner) == [kept]
    assert SECRET not in str(site.database.rows())
    assert site.owner.send("DELETE", url).status_code == 404
    assert _put(site.owner, deleted, content()).status_code == 404


def test_deleting_all_estimates_leaves_everything_else(site):
    application = site.owner.apply()
    theirs = _create(site.other)
    for _ in range(3):
        _create(site.owner, content(university=SECRET))
    for _ in range(2):  # also when there is none
        assert _result(site.owner.send("DELETE", ESTIMATES)) == (200, {"deleted": True})
        assert _estimates(site.owner) == []
    assert SECRET not in str(site.database.rows())
    assert _estimates(site.other) == [theirs]
    assert site.owner.applications() == [application]


@pytest.mark.parametrize("one", [True, False], ids=["one", "all"])
def test_the_id_of_a_deleted_estimate_is_never_used_again(site, one):
    """Another tab can still show the deleted one."""
    deleted = _create(site.owner)
    site.owner.send("DELETE", f"{ESTIMATES}/{deleted['id']}" if one else ESTIMATES)
    newer = _create(site.owner)
    assert newer["id"] > deleted["id"]
    assert _put(site.owner, deleted, FULL).status_code == 404
    assert _estimates(site.owner) == [newer]


# --- Signing in, other accounts and the package ---


@pytest.mark.parametrize("kind", ["missing", "quiz profile", "malformed"])
def test_every_request_needs_a_signed_in_account(site, kind):
    saved = _create(site.owner)
    token = signed_token({"user_id": site.owner.id, "profile_id": site.owner.id, "type": "quiz_profile"}) if kind == "quiz profile" else "not-a-jwt"
    headers = {} if kind == "missing" else {"Authorization": f"Bearer {token}"}
    one = f"{ESTIMATES}/{saved['id']}"
    for method, url, body in [
        ("GET", COSTS, None), ("POST", ESTIMATES, {"content": content(university=SECRET)}),
        ("PUT", one, {"content": content(university=SECRET), "revision": saved["revision"]}), ("DELETE", one, None), ("DELETE", ESTIMATES, None),
    ]:
        response = site.owner.send(method, url, body, headers)
        assert response.status_code == 401, (method, url)
        assert SECRET not in response.text
    assert _estimates(site.owner) == [saved]


def test_an_estimate_of_another_account_is_not_found(site):
    mine = _create(site.owner)
    assert _estimates(site.other) == []
    assert _put(site.other, mine, FULL).status_code == 404
    assert _put(site.other, mine, mine["content"]).status_code == 404, "also with the same content"
    assert site.other.send("DELETE", f"{ESTIMATES}/{mine['id']}").status_code == 404
    assert site.other.send("DELETE", ESTIMATES).status_code == 200
    assert _estimates(site.owner) == [mine]


@pytest.mark.parametrize("number", [0, -1, 2**63, 10**30])
def test_an_impossible_id_is_refused(site, number):
    saved = _create(site.owner)
    assert _put(site.owner, {**saved, "id": number}, FULL).status_code in (404, 422)
    assert site.owner.send("DELETE", f"{ESTIMATES}/{number}").status_code in (404, 422)
    assert _estimates(site.owner) == [saved]


@pytest.mark.parametrize("package, included", [
    ("free", False), ("decision_clarity", True), ("application_prep", True), ("guided_support", True),
])
def test_the_package_decides_who_can_save(site, package, included):
    saved, another = _create(site.owner), _create(site.owner)
    site.owner.set_package(package)
    assert _costs(site.owner) == {
        "can_edit": included, "limits": LIMITS[package], "exports_used": 0, "estimates": [saved, another], "test_data": NO_TEST_DATA,
    }

    answers = [_put(site.owner, saved, FULL), _post(site.owner, content())]
    if included:
        assert [answer.status_code for answer in answers] == [200, 201]
    else:
        assert [_result(answer) for answer in answers] == [(403, NOT_INCLUDED)] * 2
        assert _estimates(site.owner) == [saved, another]
    # Deleting always works.
    assert site.owner.send("DELETE", f"{ESTIMATES}/{saved['id']}").status_code == 200
    assert site.owner.send("DELETE", ESTIMATES).status_code == 200
    assert _estimates(site.owner) == []


# --- The test universities ---


@pytest.mark.parametrize("package, setting, given", [
    ("decision_clarity", "true", True), ("free", "true", False), ("decision_clarity", "false", False),
])
def test_the_invented_costs_come_only_with_the_package_and_the_setting(site, monkeypatch, package, setting, given):
    monkeypatch.setenv("COST_SAMPLE_DATA", setting)
    site.owner.set_package(package)
    before = site.database.rows()
    found = _costs(site.owner)["test_data"]
    assert found == (json.loads(records.SAMPLE_COSTS_PATH.read_text(encoding="utf-8")) if given else NO_TEST_DATA)
    assert site.database.rows() == before, "nothing invented is stored"


def test_a_cost_from_a_test_university_is_saved_without_its_amount(site):
    """Also when the test universities are off, which is how they are removed."""
    value = {
        **with_cost("rent", cost("rent", state="record")), "test_university": "t" * 40,
        "extras": [{"name": "", "from": "Test Country 2/special/household", "cost": cost(state="record")}],
    }
    assert _estimates(site.owner) == []
    assert _create(site.owner, value)["content"] == value
    for wrong in (with_cost("rent", cost("rent", state="record", amount=500)), with_extra(cost(state="record", amount=15))):
        _assert_refused(site.owner, wrong)


# --- The content ---


def _assert_refused(student, value):
    """A new estimate and a change of one are refused, and nothing is saved or repeated."""
    before = _estimates(student)
    saved = before[0] if before else _create(student)
    before = _estimates(student)
    for response in (_post(student, value), _put(student, saved, value)):
        assert response.status_code == 422, (value, response.text)
        assert SECRET not in response.text
    assert _estimates(student) == before


def _accept(student, *values):
    saved = _create(student)
    for value in values:
        saved = _change(student, saved, value)
        assert saved["content"] == value


@pytest.mark.parametrize("field, longest", [("university", 200), ("program", 200), ("name", 120)])
def test_texts_have_a_longest_length_and_no_control_characters(site, field, longest):
    def value(text):
        return with_extra(name=text) if field == "name" else content(**{field: text})

    _accept(site.owner, value("ș" * longest), value("  Ștefania 漢字 🎸 e\u0301 <b>  "), value(""))
    for text in [SECRET + "x" * (longest + 1 - len(SECRET)), f"{SECRET}\nx", *CONTROL, *NOT_TEXT]:
        _assert_refused(site.owner, value(text))


@pytest.mark.parametrize("field, allowed, refused", [
    ("test_university", [None, "test-9"], ["t" * 41, 9]),
    ("country", [None, "DE", "AT", "RO", "NL", "FR", "IT", "DK", "GB", "other"], ["", "de", "SE", SECRET, 1]),
    ("housing", ["campus", "off_campus", "home"], [None, "", "Campus", SECRET]),
    ("study_months", [1, 12], [None, 0, 13, 9.5, "9", True]),
    ("semesters", [1, 4], [None, 0, 5, 1.5, "2", True]),
    ("trips", [None, 0, 50], [-1, 51, 1.5, "2", True]),
    ("years", [1, 6], [None, 0, 7, 2.5, "3", True]),
    ("currency", CURRENCIES, [None, "", "eur", "USD", SECRET, 1]),
], ids=lambda value: value if isinstance(value, str) else "")
def test_the_values_of_each_field(site, field, allowed, refused):
    _accept(site.owner, *(content(**{field: value}) for value in allowed))
    for value in refused:
        _assert_refused(site.owner, content(**{field: value}))


@every_cost
def test_a_cost_has_only_its_own_frequencies(site, name):
    _accept(site.owner, *(with_cost(name, paid(name, frequency=frequency)) for frequency in ALLOWED[name]))
    for frequency in [*(each for each in FREQUENCIES if each not in ALLOWED[name]), None, "week"]:
        _assert_refused(site.owner, with_cost(name, paid(name, frequency=frequency)))


@every_cost
def test_only_rent_and_food_have_months_and_only_deposits_can_be_paid_back(site, name):
    if name in ("rent", "food"):
        _accept(site.owner, *(with_cost(name, paid(name, months=months)) for months in (1, 12)))
        wrong = [{"months": months} for months in (0, 13, 1.5, "10", True)]
    else:
        wrong = [{"months": 10}]
    if name in ("deposit", "university_deposit"):
        _accept(site.owner, *(with_cost(name, paid(name, refundable=value)) for value in (True, False)))
        wrong += [{"refundable": "yes"}, {"refundable": 1}]
    else:
        wrong += [{"refundable": True}, {"refundable": False}]
    for values in wrong:
        _assert_refused(site.owner, with_cost(name, paid(name, **values)))


def test_a_cost_has_an_amount_only_when_it_is_known(site):
    _accept(
        site.owner, *(with_cost("tuition", paid("tuition", amount)) for amount in (0, 0.01, 1000000)),
        *(with_cost("tuition", cost("tuition", state=state)) for state in ("unknown", "not_paid", "record")),
        *(with_cost("tuition", paid("tuition", currency=currency)) for currency in CURRENCIES),
    )
    for values in [
        *({"state": "amount", "amount": amount} for amount in (None, -0.01, 1000000.01, "100", True, float("nan"), float("inf"))),
        *({"state": state, "amount": 0} for state in ("unknown", "not_paid", "record")),
        {"state": SECRET}, {"state": None}, {"currency": "USD"}, {"currency": None},
    ]:
        _assert_refused(site.owner, with_cost("tuition", cost("tuition", **values)))


def test_a_scholarship_has_an_amount_or_none_a_currency_and_a_frequency(site):
    def value(**values):
        return content(scholarship={**NO_SCHOLARSHIP, **values})

    _accept(
        site.owner, *(value(amount=amount) for amount in (None, 0, 0.01, 1000000)), *(value(amount=100, currency=currency) for currency in CURRENCIES),
        *(value(amount=100, frequency=frequency) for frequency in ("month", "semester", "year", "once")),
    )
    for values in [
        *({"amount": amount} for amount in (-0.01, 1000000.01, "100", True, float("nan"), float("inf"))),
        *({"currency": currency} for currency in (None, "USD", SECRET)), *({"frequency": frequency} for frequency in (None, "trip", "week", SECRET)),
    ]:
        _assert_refused(site.owner, value(**values))
    for wrong in (None, 100, [], {}, SECRET):
        _assert_refused(site.owner, content(scholarship=wrong))


def test_an_extra_has_any_frequency_but_no_months_and_nothing_to_pay_back(site):
    _accept(site.owner, *(with_extra(paid(frequency=frequency)) for frequency in FREQUENCIES), with_extra(**{"from": "x" * 80}))
    _assert_refused(site.owner, with_extra(paid(frequency="week")))
    _assert_refused(site.owner, with_extra(paid(months=10)))
    _assert_refused(site.owner, with_extra(paid(refundable=True)))
    _assert_refused(site.owner, with_extra(**{"from": SECRET + "x" * 80}))
    _assert_refused(site.owner, with_extra(**{"from": 1}))


def test_there_are_at_most_20_extras(site):
    extras = with_extra()["extras"]
    _accept(site.owner, content(extras=extras * 20))
    _assert_refused(site.owner, content(extras=extras * 21))


def _places(value):
    """Every object in the content with fields of its own: how to reach it, and its fields."""
    return {
        "content": ([], value), "homes": (["homes"], value["homes"]), "costs": (["costs"], value["costs"]),
        **{housing: (["homes", housing], value["homes"][housing]) for housing in value["homes"]},
        "a cost": (["homes", "campus", "rent"], value["homes"]["campus"]["rent"]), "an extra": (["extras", 0], value["extras"][0]),
        "the scholarship": (["scholarship"], value["scholarship"]),
    }


@pytest.mark.parametrize("place", ["content", "homes", "campus", "off_campus", "home", "costs", "a cost", "an extra", "the scholarship"])
def test_every_field_must_be_there_and_no_other(site, place):
    path, fields = _places(FULL)[place]

    def changed(change):
        value = deepcopy(FULL)
        found = value
        for key in path:
            found = found[key]
        change(found)
        return value

    for field in fields:
        _assert_refused(site.owner, changed(lambda found: found.pop(field)))
    # The rent does not belong to living at home, and an amount from the test data has no place anywhere.
    # The student types no rate any more.
    for extra in ("synthetic", *(("rates",) if place == "content" else ()), *(("rent",) if place in ("home", "costs") else ()), *(("low", "records") if place == "a cost" else ())):
        _assert_refused(site.owner, changed(lambda found: found.update({extra: SECRET})))
    if place == "content":
        for rates in ({}, TYPED_RATES):
            _assert_refused(site.owner, {**FULL, "rates": rates})


@pytest.mark.parametrize("body", [
    {}, {"content": None}, {"content": SECRET}, {"content": []}, {"content": content(), "id": 1}, {"content": content(), "synthetic": SECRET}, [], SECRET,
], **SHORT)
def test_a_request_has_a_content_and_nothing_else(site, body):
    saved = _create(site.owner)
    responses = [site.owner.send("POST", ESTIMATES, body)]
    if isinstance(body, dict):
        responses.append(site.owner.send("PUT", f"{ESTIMATES}/{saved['id']}", {**body, "revision": saved["revision"]}))
    if body == {}:
        responses.append(site.owner.send("PUT", f"{ESTIMATES}/{saved['id']}", {"content": FULL}))  # without a revision
        responses.append(site.owner.send("PUT", f"{ESTIMATES}/{saved['id']}", {"content": FULL, "revision": 1}))
    for response in responses:
        assert response.status_code == 422, response.text
        assert SECRET not in response.text
    assert _estimates(site.owner) == [saved]


# --- Privacy ---


def test_answers_are_not_cached(site):
    owner, saved = site.owner, _create(site.owner)
    answers = [
        owner.send("GET", COSTS), _post(owner, content()), _put(owner, saved, FULL), _put(owner, saved, content(), "unknown"),
        owner.send("DELETE", f"{ESTIMATES}/{saved['id']}"), owner.send("DELETE", f"{ESTIMATES}/{saved['id']}"), owner.send("DELETE", ESTIMATES),
    ]
    owner.set_package("free")
    answers.append(_post(owner, content()))
    assert [answer.status_code for answer in answers] == [200, 201, 200, 409, 200, 404, 200, 403]
    assert [answer.headers.get("Cache-Control") for answer in answers] == ["no-store"] * len(answers)


def test_what_the_student_wrote_is_never_in_errors_or_logs(site, caplog, capfd):
    caplog.set_level(logging.DEBUG)
    caplog.clear()
    capfd.readouterr()
    owner, amount = site.owner, 731942.5
    written = {**with_cost("rent", paid("rent", amount)), "university": SECRET}
    saved = _create(owner, written)
    refused = [
        _put(owner, saved, {**written, "program": SECRET}, "unknown"),
        _post(owner, {**written, "synthetic": SECRET}),
        _post(owner, {**written, "housing": SECRET}),
        _post(owner, {**with_cost("rent", paid("rent", -amount)), "university": SECRET}),
        site.other.send("PUT", f"{ESTIMATES}/{saved['id']}", {"content": written, "revision": saved["revision"]}),
        site.client.post(ESTIMATES, content=f'{{"content": "{SECRET}', headers={"Content-Type": "application/json", **owner.headers}),
    ]
    owner.set_package("free")
    refused.append(_post(owner, written))
    assert [answer.status_code for answer in refused] == [409, 422, 422, 422, 404, 422, 403]
    assert [answer.text for answer in refused if SECRET in answer.text or str(amount) in answer.text] == []
    assert owner.send("DELETE", ESTIMATES).status_code == 200

    assert set(site.app.held) == {0}, "a connection was still held as a response ended"
    logged = " ".join(f"{record.getMessage()} {vars(record)}" for record in caplog.records) + "".join(capfd.readouterr())
    assert [value for value in (SECRET, str(amount), "synthetic_owner", "eyJ") if value in logged] == []


# --- Databases from before ---

READ = SIGNED_IN + """
response = client.get("/api/costs", headers=headers)
assert response.status_code == 200, response.status_code
result = response.json()
"""
WRITE = SIGNED_IN + f"""
response = client.post("/api/costs/estimates", json={{"content": {FULL!r}}}, headers=headers)
assert response.status_code == 201, response.status_code
"""


def test_an_existing_database_gets_the_table_and_keeps_everything_else(backend):
    backend.start_ok()
    tables = (*EARLIER_TABLES, *APPLICATION_TABLES, *DOCUMENT_TABLES)
    _remove_later_parts(backend.database, tables)
    before = _earlier_data(backend.database, tables)
    assert len(before["student_profiles"]) == 1

    assert backend.start_ok(READ) == {
        "can_edit": True, "limits": LIMITS["application_prep"], "exports_used": 0, "estimates": [], "test_data": NO_TEST_DATA,
    }
    assert _earlier_data(backend.database, tables) == before
    written = backend.start_ok(WRITE + READ)
    assert [each["content"] for each in written["estimates"]] == [FULL]
    assert {"student_cost_estimates", "exchange_rates"} <= _tables(backend.database)
    assert backend.start_ok(READ) == written


def _tables(path):
    with closing(sqlite3.connect(path)) as connection:
        return {name for (name,) in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table'")}

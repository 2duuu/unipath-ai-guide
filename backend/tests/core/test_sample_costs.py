"""The invented costs of the test universities: when they are on, and what the shipped file holds.

Contract: docs/decisions/0036-cost-calculator.md, "Invented costs". What the page makes of them is
tested in frontend/src/lib/costRecords.test.ts.
"""
import json
from copy import deepcopy

import pytest

from tests.core.catalog_backend import BACKEND, CATALOG, OLD_CATALOG, BackendCopy, catalog_rows, write_catalog

SETTING = "COST_SAMPLE_DATA"
SAMPLE_FILE = BACKEND / "data" / "sample_costs.json"
OFF = {"universities": [], "records": []}

UNIVERSITY_FIELDS = {"id", "name_en", "name_ro", "city", "country", "study_months", "semesters"}
RECORD_FIELDS = {
    "id", "scope", "scope_id", "item", "variant", "label_en", "label_ro", "amount_min", "amount_max", "currency", "frequency",
    "months_billed", "applies_to", "compulsory", "refundable", "includes", "basis", "source_url", "excerpt", "retrieved_at",
    "academic_year", "status",
}
CURRENCIES = ["EUR", "RON", "GBP", "CHF", "SEK", "DKK", "NOK", "PLN", "CZK", "HUF", "ISK"]
FREQUENCIES = ["once", "month", "semester", "year", "trip"]
PRIVATE_ITEMS = {"private_rent", "private_deposit"}
# Every item but `special`, which can be there several times.
ITEMS = {
    "campus_rent", "campus_deposit", "university_deposit", "meal_plan", "food", "transport_ticket", "application_fee",
    "enrolment_fee", "student_union_fee", "service_fee", "local_tax", "visa_fee", "residence_permit_fee", "tuition", "materials",
    "arrival_travel", "arrival_stay", "travel_home", "personal", "health_insurance", *PRIVATE_ITEMS,
}


# --- Synthetic file ---


def cost_record(scope_id="synthetic-1", item="campus_rent", variant=None, **values):
    return {
        "id": "/".join(filter(None, (scope_id, item, variant))), "scope": "university", "scope_id": scope_id, "item": item,
        "variant": variant, "label_en": None, "label_ro": None,
        "amount_min": 111, "amount_max": 222, "currency": "EUR", "frequency": "month", "months_billed": None,
        "applies_to": None, "compulsory": None, "refundable": None, "includes": None, "basis": "invented",
        "source_url": None, "excerpt": None, "retrieved_at": None, "academic_year": None, "status": "found", **values,
    }


LABELS = {"label_en": "Synthetic fee", "label_ro": "Taxă sintetică"}
SPECIAL = {"id": "synthetic-1/special/fee", "item": "special", "variant": "fee", **LABELS}
NO_AMOUNT = {"amount_min": None, "amount_max": None, "currency": None, "frequency": None}
SYNTHETIC = {
    "universities": [{
        "id": "synthetic-1", "name_en": "Synthetic One", "name_ro": "Sintetica Unu", "city": "Testville",
        "country": "Testland", "study_months": 9, "semesters": 3,
    }],
    "records": [
        cost_record(),
        cost_record("Testville", "food", scope="city", amount_min=50, amount_max=50),
        cost_record("Testland", "special", "fee", scope="country", frequency="once", **LABELS),
    ],
}


def changed(**values):
    """The synthetic file with other values in its first record."""
    data = deepcopy(SYNTHETIC)
    data["records"][0].update(values)
    return data


def changed_university(**values):
    data = deepcopy(SYNTHETIC)
    data["universities"][0].update(values)
    return data


def with_records(*records):
    return {**SYNTHETIC, "records": list(records)}


def without(part, field):
    data = deepcopy(SYNTHETIC)
    del data[part][0][field]
    return data


def write(path, data):
    path.write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")
    return path


@pytest.fixture
def costs(monkeypatch):
    """The module under test, with none of the settings on."""
    from app.costs import records

    for name in (SETTING, "QUIZ_SAMPLE_DATA", "APP_ENV"):
        monkeypatch.delenv(name, raising=False)
    return records


@pytest.fixture
def read(costs, monkeypatch, tmp_path):
    """Read this data as if it were the shipped file."""
    def read_file(data):
        monkeypatch.setattr(costs, "SAMPLE_COSTS_PATH", write(tmp_path / "costs.json", data))
        monkeypatch.setenv(SETTING, "true")
        return costs.sample_costs()
    return read_file


# --- The setting ---


@pytest.mark.parametrize("setting", [None, "", "  ", "false", " False "])
def test_invented_costs_are_off_by_default(costs, monkeypatch, setting):
    if setting is not None:
        monkeypatch.setenv(SETTING, setting)
    assert costs.sample_costs() == OFF


@pytest.mark.parametrize("setting", ["true", " TRUE "])
def test_the_file_is_returned_as_it_is_when_on(costs, monkeypatch, tmp_path, setting):
    monkeypatch.setattr(costs, "SAMPLE_COSTS_PATH", write(tmp_path / "costs.json", SYNTHETIC))
    monkeypatch.setenv(SETTING, setting)
    assert costs.sample_costs() == SYNTHETIC


@pytest.mark.parametrize("setting", ["1", "yes", "on", "tru"])
def test_any_other_setting_is_refused(costs, monkeypatch, setting):
    monkeypatch.setenv(SETTING, setting)
    with pytest.raises(RuntimeError, match=SETTING):
        costs.sample_costs()


@pytest.mark.parametrize("environment", ["production", " Production "])
def test_production_refuses_invented_costs(costs, monkeypatch, tmp_path, environment):
    monkeypatch.setattr(costs, "SAMPLE_COSTS_PATH", write(tmp_path / "costs.json", SYNTHETIC))
    monkeypatch.setenv(SETTING, "true")
    monkeypatch.setenv("APP_ENV", environment)
    with pytest.raises(RuntimeError, match=SETTING):
        costs.sample_costs()


def test_production_without_invented_costs_works(costs, monkeypatch):
    monkeypatch.setenv("APP_ENV", "production")
    assert costs.sample_costs() == OFF


def test_the_two_sample_settings_do_not_affect_each_other(costs, monkeypatch, tmp_path):
    from app.quiz.v2.data import sample_details

    monkeypatch.setattr(costs, "SAMPLE_COSTS_PATH", write(tmp_path / "costs.json", SYNTHETIC))
    monkeypatch.setenv("QUIZ_SAMPLE_DATA", "true")
    assert costs.sample_costs() == OFF
    monkeypatch.setenv(SETTING, "true")
    monkeypatch.delenv("QUIZ_SAMPLE_DATA")
    assert (costs.sample_costs(), sample_details()) == (SYNTHETIC, {})
    monkeypatch.setenv("QUIZ_SAMPLE_DATA", "invalid")
    assert costs.sample_costs() == SYNTHETIC


# --- The file ---


def test_a_missing_file_matters_only_when_it_is_needed(costs, monkeypatch, tmp_path):
    monkeypatch.setattr(costs, "SAMPLE_COSTS_PATH", tmp_path / "missing.json")
    assert costs.sample_costs() == OFF
    monkeypatch.setenv(SETTING, "true")
    with pytest.raises(RuntimeError, match=SETTING):
        costs.sample_costs()


def test_another_path_is_read_again(costs, monkeypatch, tmp_path):
    monkeypatch.setenv(SETTING, "true")
    other = changed(amount_min=7, amount_max=8)
    for name, data in (("one.json", SYNTHETIC), ("two.json", other), ("one.json", SYNTHETIC)):
        monkeypatch.setattr(costs, "SAMPLE_COSTS_PATH", write(tmp_path / name, data))
        assert costs.sample_costs() == data


ALLOWED = {
    "no amount: not published": {**NO_AMOUNT, "status": "not_published"},
    "no amount: not searched": {**NO_AMOUNT, "status": "not_searched"},
    "zero": {"amount_min": 0, "amount_max": 0},
    **{item: {"id": f"synthetic-1/{item}", "item": item, "frequency": "once"} for item in ("arrival_travel", "arrival_stay")},
    "fractions": {"amount_min": 0.5, "amount_max": 12.75},
    "who it applies to": {"applies_to": "bachelor"},
    "a variant": {"id": "synthetic-1/campus_rent/single room", "variant": "single room"},
    "a special cost": SPECIAL,
    "a special cost without an amount": {**SPECIAL, **NO_AMOUNT, "status": "not_published"},
    "one month billed": {"months_billed": 1},
    "twelve months billed": {"months_billed": 12},
    "answers": {"compulsory": True, "refundable": False, "includes": ["utilities", "internet"]},
    "nothing included": {"includes": []},
    "a fee with the ticket": {"id": "synthetic-1/student_union_fee", "item": "student_union_fee", "includes": ["transport_ticket"]},
    "everything included": {"includes": ["utilities", "internet", "transport_ticket"]},
    **{currency: {"currency": currency} for currency in CURRENCIES},
    **{frequency: {"frequency": frequency} for frequency in FREQUENCIES},
}


@pytest.mark.parametrize("values", ALLOWED.values(), ids=ALLOWED)
def test_allowed_values_are_accepted(read, values):
    assert read(changed(**values)) == changed(**values)


@pytest.mark.parametrize("values", [
    {"study_months": 1}, {"study_months": 12}, {"semesters": 1}, {"semesters": 4}], ids=str)
def test_the_limits_of_a_university_are_accepted(read, values):
    assert read(changed_university(**values)) == changed_university(**values)


@pytest.mark.parametrize("records", [
    [cost_record(variant="single"), cost_record(variant="double"), cost_record()],
    [cost_record(item="special", variant=name, **LABELS) for name in ("one", "two")],
    [cost_record("synthetic-1", "visa_fee"), cost_record("Testville", "visa_fee", scope="city"),
     cost_record("Testland", "visa_fee", scope="country")],
], ids=["variants of an item", "special costs", "one item in every scope"])
def test_several_records_of_one_item_are_accepted(read, records):
    assert read(with_records(*records)) == with_records(*records)


INVALID = {
    "not JSON": "{",
    "empty": "",
    "a list": [],
    "no universities": {"records": []},
    "no records": {"universities": []},
    "records not a list": {**SYNTHETIC, "records": {}},
    "unknown university field": changed_university(website="https://example.test"),
    "university twice": {**SYNTHETIC, "universities": SYNTHETIC["universities"] * 2},
    **{f"university {name}={value!r}": changed_university(**{name: value}) for name, value in [
        ("study_months", 0), ("study_months", 13), ("study_months", 9.5), ("study_months", "9"), ("study_months", None),
        ("semesters", 0), ("semesters", 5), ("semesters", 1.5), ("semesters", "2"), ("semesters", None)]},
    "record twice": with_records(cost_record(), cost_record()),
    "variant twice": with_records(cost_record(variant="single"), cost_record(variant="single")),
    **{f"university without {field}": without("universities", field) for field in sorted(UNIVERSITY_FIELDS)},
    **{f"record without {field}": without("records", field) for field in sorted(RECORD_FIELDS)},
    **{f"{name}={value!r}": changed(**{name: value}) for name, value in [
        ("note", "unknown field"), ("id", "synthetic-1/food"), ("id", "other/campus_rent"),
        ("id", "synthetic-1/campus_rent/single"), ("variant", "single"),  # the ID and the variant differ
        ("label_en", "Rent"), ("label_ro", "Chirie"),  # only a special cost has a name
        ("scope", "country"), ("scope", None), ("variant", 3), ("applies_to", 3),
        ("amount_min", -1), ("amount_min", 223), ("amount_min", "111"), ("amount_min", True), ("amount_min", None),
        ("amount_max", None), ("amount_max", float("nan")), ("amount_max", float("inf")),
        ("currency", "USD"), ("currency", "eur"), ("currency", None), ("frequency", "week"), ("frequency", None),
        ("months_billed", 0), ("months_billed", 13), ("months_billed", 1.5), ("months_billed", "10"),
        ("compulsory", "yes"), ("compulsory", 1), ("refundable", "no"), ("refundable", 0),
        ("includes", "utilities"), ("includes", ["water"]), ("includes", ["transport"]), ("includes", ["transport_ticket", "water"]),
        ("basis", "official"), ("basis", "published_estimate"), ("basis", "statistics"), ("basis", None),
        ("source_url", "https://example.test/fees"), ("excerpt", "Synthetic"), ("retrieved_at", "2026-12-01"),
        ("academic_year", "2026-2027"), ("status", "guess"), ("status", None),
        ("status", "not_published"), ("status", "not_searched"),  # these still have the amount
    ]},
    **{f"{name} without an amount": changed(**{**NO_AMOUNT, "status": "not_published", name: value}) for name, value in [
        ("amount_min", 0), ("amount_max", 0), ("currency", "EUR"), ("frequency", "month")]},
    "special cost without a variant": changed(**{**SPECIAL, "id": "synthetic-1/special", "variant": None}),
    **{f"special cost with {name}={value!r}": changed(**{**SPECIAL, name: value})
       for name in LABELS for value in (None, "", "  ", 3)},
    "special cost without an amount or a name": changed(
        **{**SPECIAL, **NO_AMOUNT, "status": "not_published", "label_en": None, "label_ro": None}),
    "unknown item": changed(id="synthetic-1/castle", item="castle"),
    "unknown university": changed(id="synthetic-2/campus_rent", scope_id="synthetic-2"),
    "unknown city": changed(id="Elsewhere/campus_rent", scope="city", scope_id="Elsewhere"),
    "unknown country": changed(id="Elsewhere/campus_rent", scope="country", scope_id="Elsewhere"),
    "a university as a city": changed(scope="city"),
    "a city as a country": changed(id="Testville/campus_rent", scope="country", scope_id="Testville"),
    "a country as a city": changed(id="Testland/campus_rent", scope="city", scope_id="Testland"),
    "a city as a university": changed(id="Testville/campus_rent", scope_id="Testville"),
}


@pytest.mark.parametrize("data", INVALID.values(), ids=INVALID)
def test_an_invalid_file_is_refused(read, data):
    with pytest.raises(RuntimeError, match=SETTING):
        read(data)


# --- The start of the app ---

READ_COSTS = "from app.costs.records import sample_costs; result = sample_costs()"


@pytest.fixture(scope="module")
def backend_copy(tmp_path_factory):
    copy = BackendCopy(tmp_path_factory.mktemp("costs"))
    write_catalog(copy.catalog, OLD_CATALOG)
    write(copy.data / SAMPLE_FILE.name, SYNTHETIC)
    return copy


def assert_refused(run):
    assert not run.started, "the app started"
    assert SETTING in run.output


def test_the_app_starts_with_invented_costs_and_stores_none(backend_copy):
    settings = {"QUIZ_SAMPLE_DATA": None}
    assert backend_copy.start_ok(READ_COSTS, **settings, **{SETTING: None}) == OFF
    before = catalog_rows(backend_copy.catalog)
    assert backend_copy.start_ok(READ_COSTS, **settings, **{SETTING: "true"}) == SYNTHETIC
    assert catalog_rows(backend_copy.catalog) == before
    assert catalog_rows(backend_copy.database) == before


def test_an_invalid_setting_stops_the_start(backend_copy):
    assert_refused(backend_copy.start(**{SETTING: "yes"}))


def test_production_does_not_start_with_invented_costs(backend_copy):
    assert_refused(backend_copy.start(**{SETTING: "true", "APP_ENV": "production"}))


@pytest.mark.parametrize("data", [None, "{", changed(basis="official")], ids=["missing", "not JSON", "official"])
def test_a_missing_or_invalid_file_stops_the_start_only_when_it_is_needed(tmp_path, data):
    copy = BackendCopy(tmp_path)
    write_catalog(copy.catalog, OLD_CATALOG)
    if data is not None:
        write(copy.data / SAMPLE_FILE.name, data)
    assert_refused(copy.start(**{SETTING: "true"}))
    copy.start_ok(**{SETTING: None})


# --- The shipped file ---


@pytest.fixture
def shipped():
    assert SAMPLE_FILE.is_file(), "backend/data/sample_costs.json is missing"
    return json.loads(SAMPLE_FILE.read_text(encoding="utf-8"))


def items_of(shipped, number):
    """The records that apply to a test university, by item: its own and those of its city and country, without special costs."""
    university = next(each for each in shipped["universities"] if each["id"] == f"test-{number}")
    scopes = {("university", university["id"]), ("city", university["city"]), ("country", university["country"])}
    found = [each for each in shipped["records"] if (each["scope"], each["scope_id"]) in scopes and each["item"] != "special"]
    items = {each["item"]: each for each in found}
    assert len(items) == len(found), "an item has two records"
    return items


def test_the_shipped_file_is_accepted_unchanged(costs, monkeypatch, shipped):
    assert costs.SAMPLE_COSTS_PATH == SAMPLE_FILE
    monkeypatch.setenv(SETTING, "true")
    assert costs.sample_costs() == shipped


def test_the_shipped_universities(shipped):
    assert set(shipped) == {"universities", "records"}
    assert all(set(each) == UNIVERSITY_FIELDS for each in shipped["universities"])
    assert [(each["id"], each["name_en"], each["name_ro"]) for each in shipped["universities"]] == [
        (f"test-{number}", f"Test University {number}", f"Universitatea de test {number}") for number in range(1, 11)]
    assert [each["country"] for each in shipped["universities"]] == ["Test Country 1"] * 8 + ["Test Country 2", "Test Country 1"]
    assert {(each["study_months"], each["semesters"]) for each in shipped["universities"]} == {(10, 2)}


def test_no_test_university_is_in_the_catalog(shipped):
    catalog = catalog_rows(CATALOG, ("universities",))["universities"]
    real = {(row[name] or "").strip().lower() for row in catalog for name in ("name", "name_en")}
    ours = {each[name].strip().lower() for each in shipped["universities"] for name in ("name_en", "name_ro")}
    assert ours and not ours & real


def test_every_shipped_record_is_only_invented_and_has_no_source(shipped):
    assert shipped["records"]
    for each in shipped["records"]:
        assert set(each) == RECORD_FIELDS, each["id"]
        assert each["basis"] == "invented", each["id"]
        assert not any(each[name] is not None for name in ("source_url", "excerpt", "retrieved_at", "academic_year")), each["id"]
        assert each["id"] == "/".join(filter(None, (each["scope_id"], each["item"], each["variant"])))
        assert each["item"] in ITEMS | {"special"}
        if each["item"] != "special":
            assert (each["label_en"], each["label_ro"]) == (None, None), each["id"]
    assert len({each["id"] for each in shipped["records"]}) == len(shipped["records"])


# From the table of the contract: every amount that is not 0.
AMOUNTS = {
    1: {
        "campus_rent": (300, 300, "EUR", "month"), "food": (200, 200, "EUR", "month"),
        "transport_ticket": (20, 20, "EUR", "month"), "campus_deposit": (300, 300, "EUR", "once"),
        "enrolment_fee": (100, 100, "EUR", "once"), "student_union_fee": (30, 30, "EUR", "semester"),
        "health_insurance": (60, 60, "EUR", "year"), "materials": (100, 100, "EUR", "year"),
        "tuition": (2000, 2000, "EUR", "year"),
    },
    2: {
        "campus_rent": (None, None, None, None), "food": (200, 200, "EUR", "month"),
        "transport_ticket": (20, 20, "EUR", "month"), "campus_deposit": (200, 200, "EUR", "once"),
    },
    3: {
        "campus_rent": (400, 400, "EUR", "month"), "food": (200, 200, "EUR", "month"),
        "campus_deposit": (500, 500, "EUR", "once"),
    },
    4: {
        "campus_rent": (300, 300, "EUR", "month"), "food": (200, 200, "EUR", "month"),
        "transport_ticket": (75, 75, "EUR", "semester"),
    },
    5: {
        "campus_rent": (4000, 4000, "SEK", "month"), "food": (2000, 2000, "SEK", "month"),
        "enrolment_fee": (50, 50, "EUR", "once"),
    },
    6: {
        "campus_rent": (350, 350, "EUR", "month"), "meal_plan": (180, 180, "EUR", "month"),
        "private_rent": (400, 400, "EUR", "month"), "food": (220, 220, "EUR", "month"),
    },
    8: {
        "campus_rent": (300, 360, "EUR", "month"), "food": (200, 200, "EUR", "month"),
        "campus_deposit": (300, 300, "EUR", "once"),
    },
    9: {
        "campus_rent": (500, 500, "EUR", "month"), "food": (200, 200, "EUR", "month"),
        "campus_deposit": (500, 500, "EUR", "once"), "university_deposit": (1000, 1000, "EUR", "once"),
    },
    10: {
        "campus_rent": (300, 300, "EUR", "month"), "food": (200, 200, "EUR", "month"),
        "arrival_travel": (220, 220, "EUR", "once"), "arrival_stay": (90, 90, "EUR", "once"),
    },
}


@pytest.mark.parametrize("number", AMOUNTS)
def test_the_shipped_amounts_are_those_of_the_contract(shipped, number):
    items = items_of(shipped, number)
    assert set(items) == (ITEMS if number == 6 else ITEMS - PRIVATE_ITEMS)
    amounts = {item: (each["amount_min"], each["amount_max"], each["currency"], each["frequency"])
               for item, each in items.items() if (each["amount_min"], each["amount_max"]) != (0, 0)}
    assert amounts == AMOUNTS[number]
    rent_missing = {"campus_rent": "not_published"} if number == 2 else {}
    assert {item: each["status"] for item, each in items.items() if each["status"] != "found"} == rent_missing


def test_the_only_special_costs_are_those_of_the_country_of_university_9(shipped):
    special = [each for each in shipped["records"] if each["item"] == "special"]
    assert {(each["scope"], each["scope_id"], each["status"]) for each in special} == {("country", "Test Country 2", "found")}
    assert sorted((each["label_en"], each["label_ro"], each["amount_min"], each["amount_max"], each["currency"], each["frequency"])
                  for each in special) == [
        ("Test household fee", "Taxă de test pe locuință", 15, 15, "EUR", "month"),
        ("Test registration", "Înregistrare de test", 40, 40, "EUR", "once"),
    ]
    assert len({each["variant"] for each in special}) == 2 and all(each["variant"] for each in special)


def test_the_country_of_the_other_universities_has_no_records(shipped):
    assert not [each["id"] for each in shipped["records"] if each["scope_id"] == "Test Country 1"]


def test_university_7_has_no_records(shipped):
    assert items_of(shipped, 7) == {}


def test_the_shipped_details_that_the_calculation_needs(shipped):
    items = {number: items_of(shipped, number) for number in AMOUNTS}
    assert {number: items[number]["campus_deposit"]["refundable"] for number in (1, 2, 3, 8, 9)} == {
        1: True, 2: True, 3: False, 8: None, 9: True}
    assert items[9]["university_deposit"]["refundable"] is False
    assert items[6]["meal_plan"]["compulsory"] is True
    assert items[8]["campus_rent"]["months_billed"] == 12
    rents = [each for each in shipped["records"] if each["item"] in ("campus_rent", "private_rent") and each["status"] == "found"]
    assert len(rents) == 9
    assert all(sorted(each["includes"] or []) == ["internet", "utilities"] for each in rents)


def test_universities_1_and_2_share_the_food_and_transport_of_their_city(shipped):
    first, second = items_of(shipped, 1), items_of(shipped, 2)
    for item in ("food", "transport_ticket"):
        assert first[item]["scope"] == "city"
        assert first[item] == second[item]

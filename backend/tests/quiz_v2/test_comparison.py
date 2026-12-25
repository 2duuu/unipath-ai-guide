"""The comparison data that the full quiz of version 2 returns.

Contract: docs/decisions/0019-quiz-v2-comparison.md, "Response of the full quiz" and "Facts".
The exports, saved results and privacy are in test_comparison_files.py.
"""
import json

import pytest

from tests.core.access_contract import without_access
from tests.core.catalog_backend import BackendCopy, detail, write_catalog
from tests.core.catalog_backend import program as catalog_program, university as catalog_university
from tests.core.quiz_profile_tokens import HEADER
from tests.quiz_v2.comparison_contract import (
    COMPARED_KEYS,
    COMPARISON_KEYS,
    FACTS,
    SCHEMA_VERSION,
    SHARED_KEYS,
    SOURCE,
    UNKNOWN,
    add_details,
    assert_same_fact,
    compared,
    comparison_of,
    fact,
    facts_of,
    results_in,
)
from tests.quiz_v2.contract import PARTS, SCORING_VERSION
from tests.quiz_v2.helpers import SUBMIT_FULL, SUBMIT_QUICK, add_university, answer_list, ok, program

# --- The whole comparison ---

QUICK = {
    "subjects": ["mathematics", "physics"], "budget": "up_to_5000", "priorities": ["cost"],
    "grades": {"diploma": "ro_bac", "range": "9_9.49"},
}
FULL = {"class_size": "small"}
COSTS = {"tuition_eur": {"eu_eea": 1000}, "living_costs_eur": 1000}


@pytest.fixture
def mixed(student):
    """Results in another order than the IDs: 3 and 2 are ranked, 1 and 4 are not."""
    add_university(8, program(1), program(3, {
        **COSTS, "quiz_field": "computing_it", "subjects": ["mathematics", "physics"], "class_size": "small",
        "published_level": {"ro_bac": "9_9.49"}}), name="Synthetic Alpha", website="https://example.com/ro/")
    add_university(5, program(2, {**COSTS, "subjects": ["art"], "class_size": "medium"}),
                   program(4, {"quiz_field": "law"}), name="Synthetic Beta")
    return student.full(QUICK, FULL)


def test_the_comparison_has_exactly_the_contracts_keys(mixed):
    comparison = comparison_of(mixed)
    assert set(comparison) == COMPARISON_KEYS
    assert (comparison["access"], comparison["schema_version"], comparison["scoring_version"]) == (
        "full", SCHEMA_VERSION, SCORING_VERSION)
    assert (comparison["total"], comparison["total_unranked"]) == (2, 2)
    assert comparison["in_file"] == {"ranked": 2, "unranked": 2}
    for compared_program in comparison["programs"]:
        assert set(compared_program) == COMPARED_KEYS
        assert list(compared_program["facts"]) == FACTS
        assert all(set(value) == set(UNKNOWN) for value in compared_program["facts"].values())


def test_every_program_equals_its_result_in_the_same_order(mixed):
    shown = [*mixed["matches"], *mixed["unranked"]]
    programs = comparison_of(mixed)["programs"]
    assert [p["program_id"] for p in programs] == [3, 2, 1, 4]
    assert [{key: p[key] for key in SHARED_KEYS} for p in programs] == [
        {key: result[key] for key in SHARED_KEYS} for result in shown]
    assert [p["university_id"] for p in programs] == [8, 5, 8, 5]
    assert [p["official_url"] for p in programs] == ["https://example.com/ro/", None, "https://example.com/ro/", None]


def test_a_program_without_a_score_has_none_and_no_rank(mixed):
    best, second, *others = comparison_of(mixed)["programs"]
    assert (best["rank"], best["match_score"], best["notices"]) == (1, 100, ["assumed_eu_fee"])
    assert (second["rank"], best["grades"], second["grades"]) == (2, "meets", "unknown")
    assert [(p["rank"], p["match_score"]) for p in others] == [(None, None)] * 2
    for unranked in others:
        assert [part["id"] for part in unranked["components"]] == [name for name, *_ in PARTS]
        assert all(part["points"] is None for part in unranked["components"])


def test_the_snapshot_holds_the_same_comparison(mixed):
    assert results_in(mixed["snapshot"]) == without_access(comparison_of(mixed))


@pytest.mark.parametrize("programs, quick", [
    ([], {}), ([program(1, {"quiz_field": "law"})], {"fields": {"options": ["engineering"]}}),
], ids=["empty catalog", "all filtered out"])
def test_without_any_program_the_comparison_is_empty(student, programs, quick):
    add_university(1, *programs)
    body = student.full(quick)
    assert comparison_of(body) == {
        "access": "full", "schema_version": SCHEMA_VERSION, "scoring_version": SCORING_VERSION, "total": 0, "total_unranked": 0,
        "in_file": {"ranked": 0, "unranked": 0}, "programs": []}
    assert results_in(body["snapshot"]) == without_access(body["comparison"])


def test_without_any_answer_every_program_is_compared_unranked(student):
    add_university(1, program(1), program(2))
    comparison = comparison_of(student.full({}))
    assert (comparison["total"], comparison["total_unranked"]) == (0, 2)
    assert [(p["program_id"], p["rank"], p["coverage"]) for p in comparison["programs"]] == [
        (1, None, {"known": 0, "answered": 0}), (2, None, {"known": 0, "answered": 0})]


def test_the_quick_quiz_still_has_no_comparison(student):
    """Regression guard."""
    add_university(1, program(1, {"subjects": ["mathematics"]}))
    body = student.quick(QUICK)
    assert (body["comparison"], body["snapshot"]) == (None, None)


# --- Facts from the universities and programs tables ---

FIRST_FACTS = ["city", "degree_level", "duration_years", "teaching_language", "ownership"]
UNIVERSITY = {"city": "Iasi", "type": "public"}
PROGRAM = {"degree_level": "Bachelor", "duration_years": 3, "language": "English, Romanian"}
STORED = {"city": "Iasi", "degree_level": "bachelor", "duration_years": 3, "teaching_language": "English, Romanian",
          "ownership": "public"}


@pytest.mark.parametrize("university, columns, changed", [
    ({}, {}, {}),
    ({"city": None}, {}, {"city": None}),
    ({"city": " "}, {}, {"city": None}),
    ({"city": "Bucuresti"}, {}, {"city": "Bucuresti"}),
    ({"type": " Private "}, {}, {"ownership": "private"}),
    ({"type": "research"}, {}, {"ownership": None}),
    ({"type": None}, {}, {"ownership": None}),
    ({}, {"duration_years": None}, {"duration_years": None}),
    ({}, {"duration_years": 0}, {"duration_years": None}),
    ({}, {"language": ""}, {"teaching_language": None}),
], ids=lambda value: ",".join(f"{key}={item!r}" for key, item in value.items()) or "-")
def test_five_facts_are_as_in_version_1(client, student, university, columns, changed):
    add_university(1, program(1, **{**PROGRAM, **columns}), **{**UNIVERSITY, **university})
    facts = facts_of(student.full({}))
    found = {name: facts[name] for name in FIRST_FACTS}
    assert found == {name: UNKNOWN if value is None else fact(value, "not_verified")
                     for name, value in {**STORED, **changed}.items()}

    quick = ok(client.post(SUBMIT_QUICK, json={"answers": []}))
    version_1 = ok(client.post(SUBMIT_FULL, json={"answers": []}, headers={HEADER: quick["profile_token"]}))
    assert version_1["comparison"]["schema_version"] == "1"
    assert found == {name: facts_of(version_1)[name] for name in FIRST_FACTS}


def test_a_missing_degree_level_is_unknown(student):
    """Not compared with version 1, which leaves such a program out."""
    add_university(1, program(1, degree_level=None))
    assert facts_of(student.full({}))["degree_level"] == UNKNOWN


@pytest.mark.parametrize("website, expected", [
    ("http://example.com", "http://example.com"), (None, None), ("www.example.com", None), ("javascript:alert(1)", None)])
def test_the_official_url_is_a_web_address_or_null(student, website, expected):
    add_university(1, program(1), website=website)
    [found] = compared(student.full({})).values()
    assert found["official_url"] == expected


def test_old_columns_without_a_source_are_not_used(student):
    add_university(
        1, program(1, tuition_annual_eur=98765, teaching_format=["project_based"]), size="small",
        tuition_annual_eur=98765, tuition_eu=98765)
    body = student.full({})
    facts = facts_of(body)
    assert {name: facts[name] for name in DETAILS} == dict.fromkeys(DETAILS, UNKNOWN)
    assert "98765" not in json.dumps(results_in(body["snapshot"]))


# --- Facts from program_details ---

# Fact: the row's name, its value, and what the fact shows
DETAILS = {
    "language_level": ("language_level", "B2", "B2"),
    "tuition_annual_eur": ("tuition_eur", {"eu_eea": 1000}, 1000),
    "living_costs_annual_eur": ("living_costs_eur", 4500.5, 4500.5),
    "entrance_exam": ("entrance_exam", True, True),
    "state_funded": ("state_funded", True, True),
    "scholarship": ("scholarship", True, True),
    "dorm": ("dorm", True, True),
    "theory_practice": ("theory_practice", "mostly_theory", "mostly_theory"),
    "class_size": ("class_size", "small", "small"),
}
ROWS = {name: value for name, value, _ in DETAILS.values()}
SHOWN = {name: shown for name, (_, _, shown) in DETAILS.items()}


def _known(facts):
    return {name: facts[name] for name in DETAILS}


@pytest.mark.parametrize("basis, source, status", [
    ("official", SOURCE, "verified"),
    ("official", {}, "not_verified"),
    ("editorial", SOURCE, "not_verified"),
    ("editorial", {}, "not_verified"),
], ids=["official", "official without source", "editorial with source", "editorial"])
def test_every_fact_says_whether_it_is_verified(student, basis, source, status):
    add_university(1, program(1))
    add_details(1, ROWS, basis, **source)
    shown_source = SOURCE if status == "verified" else None
    assert _known(facts_of(student.full({}))) == {
        name: fact(value, status, shown_source) for name, value in SHOWN.items()}


@pytest.mark.parametrize("change", [
    *[{name: value} for name in SOURCE for value in (None, "", " ")],
    *[{"source_url": url} for url in ("www.example.test/fees", "ftp://example.test/fees", "javascript:alert(1)", "https://")],
], ids=json.dumps)
def test_a_fact_with_an_incomplete_source_is_not_verified(student, change):
    """And no part of the source is shown, so that it does not look verified."""
    add_university(1, program(1))
    add_details(1, {"dorm": True}, **{**SOURCE, **change})
    assert facts_of(student.full({}))["dorm"] == fact(True, "not_verified")


def test_an_http_source_counts_too(student):
    add_university(1, program(1))
    source = {**SOURCE, "source_url": "http://example.test/fees"}
    add_details(1, {"dorm": True}, **source)
    assert facts_of(student.full({}))["dorm"] == fact(True, "verified", source)


def test_each_fact_has_its_own_status(student):
    add_university(1, program(1))
    add_details(1, {"dorm": True}, **SOURCE)
    add_details(1, {"scholarship": True})
    facts = facts_of(student.full({}))
    assert [facts[name]["status"] for name in ("dorm", "scholarship", "class_size")] == [
        "verified", "not_verified", "unknown"]


@pytest.mark.parametrize("name, stored", [
    ("tuition_annual_eur", {"eu_eea": 0}), ("living_costs_annual_eur", 0),
    *[(name, False) for name in ("entrance_exam", "state_funded", "scholarship", "dorm")],
])
def test_zero_and_false_are_values(student, name, stored):
    add_university(1, program(1))
    add_details(1, {DETAILS[name][0]: stored}, **SOURCE)
    expected = 0 if name == "tuition_annual_eur" else stored
    assert_same_fact(facts_of(student.full({}))[name], fact(expected, "verified", SOURCE))


@pytest.mark.parametrize("name, stored", [
    ("language_level", "native"), ("language_level", "A2"), ("tuition_annual_eur", 1000),
    ("tuition_annual_eur", {"eu_eea": 1000, "swiss": -1}), ("living_costs_annual_eur", "1000"),
    ("living_costs_annual_eur", -1), ("entrance_exam", "no"), ("state_funded", 1), ("scholarship", 0),
    ("dorm", "yes"), ("theory_practice", "mix"), ("class_size", "tiny"),
])
def test_an_invalid_value_is_unknown_and_shows_no_source(student, name, stored):
    add_university(1, program(1))
    add_details(1, {DETAILS[name][0]: stored}, **SOURCE)
    assert_same_fact(facts_of(student.full({}))[name], UNKNOWN)


@pytest.mark.parametrize("basis", ["sample", "guess", ""])
def test_a_row_with_another_basis_is_ignored(student, basis):
    add_university(1, program(1))
    add_details(1, ROWS, basis, **SOURCE)
    assert _known(facts_of(student.full({}))) == dict.fromkeys(DETAILS, UNKNOWN)


@pytest.mark.parametrize("balance, stored, expected", [
    ("balanced", None, fact("balanced", "not_verified")),
    ("unheard_of", None, UNKNOWN),
    ("balanced", "pure_theory", fact("pure_theory", "verified", SOURCE)),
    ("balanced", "mix", UNKNOWN),  # as in the score: an invalid value is unknown as a whole
], ids=["fallback", "invalid fallback", "own value wins", "invalid own value"])
def test_theory_and_practice_falls_back_to_the_old_column(student, balance, stored, expected):
    add_university(1, program(1, theory_practice_balance=balance))
    if stored:
        add_details(1, {"theory_practice": stored}, **SOURCE)
    body = student.full({"study_preference": "mix"})
    assert facts_of(body)["theory_practice"] == expected
    [found] = compared(body).values()
    [scored] = [part for part in found["components"] if part["id"] == "theory_practice"]
    assert (scored["status"] == "unknown") == (expected == UNKNOWN)


FEES = {"eu_eea": 1111, "swiss": 2222, "other": 3333}


@pytest.mark.parametrize("citizenship, missing, expected", [
    ("eu_eea", None, 1111), ("swiss", None, 2222), ("other", None, 3333),
    (None, None, 1111), ("not_sure", None, 1111),
    ("swiss", "swiss", None), ("other", "other", None), (None, "eu_eea", None),
])
def test_tuition_is_the_amount_for_the_students_citizenship(student, citizenship, missing, expected):
    """A missing amount is unknown: no other group's fee takes its place."""
    add_university(1, program(1))
    add_details(1, {"tuition_eur": {group: fee for group, fee in FEES.items() if group != missing}}, **SOURCE)
    body = student.full({}, {"citizenship": citizenship})
    assert facts_of(body)["tuition_annual_eur"] == (
        UNKNOWN if expected is None else fact(expected, "verified", SOURCE))
    text = json.dumps(results_in(body["snapshot"]))
    assert [fee for fee in FEES.values() if str(fee) in text] == ([expected] if expected else [])


# --- Invented values ---

SAMPLE_CATALOG = {
    "universities": [catalog_university(1, "Synthetic Alpha")],
    "programs": [
        catalog_program(1, 1, "Real value"), catalog_program(2, 1, "Only invented values"),
        catalog_program(3, 1, "Old column", theory_practice_balance="balanced"),
        catalog_program(4, 1, "Invalid real value"), catalog_program(5, 1, "Fee of another group"),
    ],
    "courses": [], "admission_criteria": [],
    "program_details": [
        detail(1, "dorm", False, basis="official", **SOURCE), detail(4, "dorm", "yes", basis="official", **SOURCE)],
}
SAMPLE_ROWS = [
    {"program_id": 1, "name": "dorm", "value": True}, {"program_id": 1, "name": "living_costs_eur", "value": 0},
    *[{"program_id": 2, "name": name, "value": value} for name, value in ROWS.items()],
    {"program_id": 3, "name": "theory_practice", "value": "pure_theory"},
    {"program_id": 4, "name": "dorm", "value": True},
    {"program_id": 5, "name": "tuition_eur", "value": {"swiss": 2000}},
]
SAMPLE_SCRIPT = f"""
quick = client.post({SUBMIT_QUICK!r}, json={{"quiz_version": 2, "answers": []}})
assert quick.status_code == 200, quick.text
full = client.post({SUBMIT_FULL!r}, headers={{{HEADER!r}: quick.json()["profile_token"]}},
                   json={{"answers": {answer_list({"support": ["dorm"]})!r}}})
assert full.status_code == 200, full.text
result = full.json()
"""


@pytest.fixture(scope="module")
def sample_backend(tmp_path_factory):
    copy = BackendCopy(tmp_path_factory.mktemp("sample_comparison"))
    write_catalog(copy.catalog, SAMPLE_CATALOG)
    (copy.data / "sample_program_details.json").write_text(json.dumps(SAMPLE_ROWS), encoding="utf-8")
    return copy


def test_invented_values_are_marked_and_never_replace_a_stored_one(sample_backend):
    programs = compared(sample_backend.start_ok(SAMPLE_SCRIPT, QUIZ_SAMPLE_DATA="true"))
    assert_same_fact(programs[1]["facts"]["dorm"], fact(False, "verified", SOURCE))
    assert_same_fact(programs[1]["facts"]["living_costs_annual_eur"], fact(0, "sample"))
    assert _known(programs[2]["facts"]) == {name: fact(value, "sample") for name, value in SHOWN.items()}
    assert programs[2]["facts"]["city"] == fact("Testville", "not_verified")
    assert programs[3]["facts"]["theory_practice"] == fact("balanced", "not_verified")
    assert programs[4]["facts"]["dorm"] == UNKNOWN
    assert programs[5]["facts"]["tuition_annual_eur"] == UNKNOWN
    assert {id: found["sample_data"] for id, found in programs.items()} == {1: True, 2: True, 3: False, 4: False, 5: True}


def test_without_the_setting_no_value_is_invented(sample_backend):
    programs = compared(sample_backend.start_ok(SAMPLE_SCRIPT, QUIZ_SAMPLE_DATA=None))
    assert _known(programs[2]["facts"]) == dict.fromkeys(DETAILS, UNKNOWN)
    statuses = {value["status"] for found in programs.values() for value in found["facts"].values()}
    assert statuses == {"verified", "not_verified", "unknown"}

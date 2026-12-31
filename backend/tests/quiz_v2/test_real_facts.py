"""The facts of real programs in the results, the comparison and the list of universities.

Contract: docs/decisions/0037-real-programs-in-the-catalog.md, "The values" and "In the API". The
website's own data is not used here: every value is invented.
"""
import json
import logging

import pytest

from tests.core.every_answer import PRIORITIES, every_full_answer, every_quick_answer
from tests.core.real_programs import NO_YEAR, RIGHT, WRONG, deadline
from tests.quiz_v2.comparison_contract import SOURCE, UNKNOWN, add_details, assert_same_fact, compared, fact, facts_of, results_in
from tests.quiz_v2.contract import FIELDS
from tests.quiz_v2.helpers import add_university, ok, only, part, program

IN_COMPARISON = ("application_deadlines", "semester_fee_eur", "places", "bac_profiles", "extra_language")
EVERY_RIGHT = [(name, value) for name in IN_COMPARISON for value in RIGHT[name]]
EVERY_WRONG = [(name, value) for name in IN_COMPARISON for value in WRONG[name]]
short = {"ids": lambda value: value if isinstance(value, str) else json.dumps(value)[:60]}
DEADLINES = [deadline(), NO_YEAR]


def listed(client):
    """The programs in GET /api/universities, by ID."""
    universities = ok(client.get("/api/universities"))["universities"]
    return {found["id"]: found for university in universities for found in university["programs"]}


# --- The five facts of the comparison ---


@pytest.mark.parametrize("name, value", EVERY_RIGHT, **short)
def test_a_known_fact_is_in_the_comparison_with_its_source(student, name, value):
    add_university(1, program(1))
    add_details(1, {name: value}, **SOURCE)
    body = student.full({})
    found = facts_of(body)[name]
    assert found == fact(value, "verified", SOURCE)
    assert json.dumps(found["value"]) == json.dumps(value)  # True is not 1
    [saved] = results_in(body["snapshot"])["programs"]
    assert saved["facts"][name] == found


def test_the_facts_that_nobody_knows_are_unknown(student):
    add_university(1, program(1))
    facts = facts_of(student.full({}))
    assert {name: facts[name] for name in IN_COMPARISON} == dict.fromkeys(IN_COMPARISON, UNKNOWN)


@pytest.mark.parametrize("name, value", EVERY_WRONG, **short)
def test_a_value_of_the_wrong_form_is_unknown_and_logged(student, caplog, name, value):
    add_university(1, program(417))
    add_details(417, {name: value}, **SOURCE)
    with caplog.at_level(logging.INFO, logger="app"):
        body = student.full({})
    assert facts_of(body)[name] == UNKNOWN
    if name == "application_deadlines":
        assert only(body)[name] is None
    assert [r for r in caplog.records if "417" in r.getMessage() and name in r.getMessage()], "not logged"


def test_correct_values_are_not_logged(student, caplog):
    add_university(1, program(417))
    add_details(417, {name: values[0] for name, values in RIGHT.items()}, **SOURCE)
    with caplog.at_level(logging.INFO, logger="app"):
        student.full({})
    assert "417" not in caplog.text


@pytest.mark.parametrize("basis", ["sample", "guess", ""])
def test_a_row_with_another_basis_is_ignored(client, student, basis):
    add_university(1, program(1, duration_years=4), website="https://example.com/")
    add_details(1, {name: RIGHT[name][-1] for name in (*IN_COMPARISON, "length_semesters", "city", "program_page")}, basis, **SOURCE)
    body = student.full({})
    facts = facts_of(body)
    assert {name: facts[name] for name in IN_COMPARISON} == dict.fromkeys(IN_COMPARISON, UNKNOWN)
    assert (facts["city"]["value"], facts["duration_years"]["value"]) == ("Iasi", 4)
    assert compared(body)[1]["official_url"] == "https://example.com/"
    assert (only(body)["application_deadlines"], listed(client)[1]["application_deadlines"]) == (None, None)


def test_the_export_has_the_facts_too(client, student):
    add_university(1, program(1))
    add_details(1, {name: RIGHT[name][0] for name in IN_COMPARISON}, **SOURCE)
    body = student.full({})
    [exported] = ok(client.post(
        "/api/exports/comparison", json={"format": "xlsx", "snapshot": body["snapshot"]}, headers=student.account))["programs"]
    assert {name: exported["facts"][name]["value"] for name in IN_COMPARISON} == {name: RIGHT[name][0] for name in IN_COMPARISON}


# --- Deadlines in the results and in the list of universities ---


@pytest.fixture
def two_programs():
    """Program 1 is ranked with a mathematics student and has deadlines. Program 2 has neither."""
    add_university(1, program(1, {"subjects": ["mathematics"]}), program(2))
    add_details(1, {"application_deadlines": DEADLINES}, **SOURCE)


def test_every_program_in_the_results_says_its_deadlines_or_null(student, two_programs):
    body = student.full({"subjects": ["mathematics"]})
    assert [(found["program_id"], found["application_deadlines"]) for found in body["matches"]] == [(1, DEADLINES)]
    assert [(found["program_id"], found["application_deadlines"]) for found in body["unranked"]] == [(2, None)]


def test_the_list_of_universities_says_the_deadlines_of_each_program_or_null(client, two_programs):
    assert listed(client) == {
        1: {"id": 1, "name": "Program 1", "application_deadlines": DEADLINES},
        2: {"id": 2, "name": "Program 2", "application_deadlines": None}}


@pytest.mark.parametrize("value", WRONG["application_deadlines"][:12], ids=lambda value: json.dumps(value)[:60])
def test_the_list_of_universities_never_has_an_invalid_deadline(client, two_programs, value):
    add_details(2, {"application_deadlines": value}, **SOURCE)
    assert listed(client)[2]["application_deadlines"] is None
    assert listed(client)[1]["application_deadlines"] == DEADLINES


# --- Length ---


@pytest.mark.parametrize("semesters, years", [(1, 0.5), (4, 2), (6, 3), (7, 3.5), (14, 7)])
def test_the_length_in_semesters_replaces_the_years(student, semesters, years):
    add_university(1, program(1, duration_years=4))
    add_details(1, {"length_semesters": semesters}, **SOURCE)
    body = student.full({})
    assert only(body)["duration_years"] == years
    assert facts_of(body)["duration_years"] == fact(years, "verified", SOURCE)


@pytest.mark.parametrize("semesters", WRONG["length_semesters"], ids=json.dumps)
def test_a_wrong_length_leaves_what_is_stored(student, semesters):
    add_university(1, program(1, duration_years=4), program(2, duration_years=None))
    for id in (1, 2):
        add_details(id, {"length_semesters": semesters}, **SOURCE)
    body = student.full({})
    assert {id: found["facts"]["duration_years"] for id, found in compared(body).items()} == {1: fact(4, "not_verified"), 2: UNKNOWN}
    assert {found["program_id"]: found["duration_years"] for found in body["unranked"]} == {1: 4, 2: None}


# --- The city and the page of a program ---


def test_a_programs_own_city_replaces_that_of_its_university(student):
    add_university(1, program(1), program(2), city="Testville", country="Netherlands")
    add_details(1, {"city": "Othertown"}, **SOURCE)
    body = student.full({}, {"place": {"kind": "cities", "cities": ["Othertown"]}})
    results = {found["program_id"]: found for found in [*body["matches"], *body["unranked"]]}
    assert {id: found["university_location"] for id, found in results.items()} == {
        1: "Othertown, Netherlands", 2: "Testville, Netherlands"}
    assert {id: found["facts"]["city"]["value"] for id, found in compared(body).items()} == {1: "Othertown", 2: "Testville"}
    assert part(results[1], "city")["points"] > part(results[2], "city")["points"] == 0


def test_the_quiz_offers_the_cities_where_programs_are_taught(student):
    add_university(1, program(1), city="Testville")
    add_university(2, program(2), city="Exampleton")
    add_details(1, {"city": "Othertown"}, **SOURCE)
    [place] = [question for question in student.full_questions({}) if question["id"] == "place"]
    assert place["cities"] == ["Exampleton", "Othertown"]


@pytest.mark.parametrize("city", WRONG["city"], ids=json.dumps)
def test_a_wrong_city_leaves_that_of_the_university(student, city):
    add_university(1, program(1), city="Testville", country="Germany")
    add_details(1, {"city": city}, **SOURCE)
    body = student.full({})
    assert facts_of(body)["city"] == fact("Testville", "not_verified")
    assert only(body)["university_location"] == "Testville, Germany"


def test_the_programs_page_is_its_official_link(student):
    add_university(1, program(1), program(2), website="https://example.com/")
    add_details(1, {"program_page": "https://example.com/program"}, **SOURCE)
    assert {id: found["official_url"] for id, found in compared(student.full({})).items()} == {
        1: "https://example.com/program", 2: "https://example.com/"}


@pytest.mark.parametrize("page", WRONG["program_page"], ids=json.dumps)
def test_a_wrong_page_leaves_the_universitys_website(student, page):
    add_university(1, program(1), website="https://example.com/")
    add_details(1, {"program_page": page}, **SOURCE)
    assert compared(student.full({}))[1]["official_url"] == "https://example.com/"


def test_the_city_and_the_teaching_language_have_their_source(student):
    """Point 6: a fact is shown with its page. Both also have a column, which has no source."""
    add_university(1, program(1))
    add_details(1, {"city": "Othertown", "teaching_language": "English"}, **SOURCE)
    facts = facts_of(student.full({}))
    assert facts["city"] == fact("Othertown", "verified", SOURCE)
    assert facts["teaching_language"] == fact("English", "verified", SOURCE)


# --- Unknown is not zero, and the new facts do not change a score ---


def test_a_tuition_of_0_is_known_and_a_missing_one_is_not(student):
    add_university(1, program(1), program(2), country="Germany")
    add_details(1, {"tuition_eur": {"eu_eea": 0}}, **SOURCE)
    programs = compared(student.full({}))
    assert_same_fact(programs[1]["facts"]["tuition_annual_eur"], fact(0, "verified", SOURCE))
    assert programs[2]["facts"]["tuition_annual_eur"] == UNKNOWN


def test_the_semester_fee_is_not_part_of_the_tuition(student):
    add_university(1, program(1), program(2))
    add_details(1, {"tuition_eur": {"eu_eea": 0}, "semester_fee_eur": {"amount": 365.1}}, **SOURCE)
    add_details(2, {"semester_fee_eur": {"amount": 365.1}}, **SOURCE)
    programs = compared(student.full({}))
    assert_same_fact(programs[1]["facts"]["tuition_annual_eur"], fact(0, "verified", SOURCE))
    assert programs[2]["facts"]["tuition_annual_eur"] == UNKNOWN


def test_the_new_facts_never_filter_or_score_a_program(student):
    """The Bac profiles and another required language least of all."""
    known = {"subjects": ["mathematics"], "tuition_eur": {"eu_eea": 1000}, "living_costs_eur": 1000}
    add_university(1, program(1, known), program(2, known))
    add_details(2, {"bac_profiles": {"accepted": ["real"], "theoretical_only": True}, "extra_language": {"language": "de", "level": "A2"},
                    "places": {"count": 1, "selection": True}, "semester_fee_eur": {"amount": 90000},
                    "application_deadlines": [deadline(date="2020-01-01")]}, **SOURCE)
    body = student.full(
        {"subjects": ["mathematics"], "budget": "up_to_5000", "languages": [{"language": "en", "level": "B2"}],
         "grades": {"diploma": "ro_bac", "range": "6_6.99"}},
        {"deal_breakers": ["over_budget", "entrance_exam"], "citizenship": "eu_eea"})
    first, second = body["matches"]
    assert body["filtered"] == []
    for key in ("match_score", "coverage", "components", "grades", "notices"):
        assert first[key] == second[key], key


# --- What a score needs ---

# As the website's catalog knows a program. Only the field suits the students below: a program of another field is left out.
FACTS = {"teaching_language": "English", "tuition_eur": {"eu_eea": 0}, "living_costs_eur": 90000}
OUR_TAGS = {"specializations": ["nursing_care"], "subjects": ["biology"],
            "activities": ["experimenting"], "combines": ["with_sciences"]}


def add_known_program(field):
    add_university(1, program(1), country="Austria")
    add_details(1, FACTS, **SOURCE)
    add_details(1, {"quiz_field": field, **OUR_TAGS}, "editorial")


@pytest.mark.parametrize("field", FIELDS)
@pytest.mark.parametrize("priorities", PRIORITIES, ids="-".join)
@pytest.mark.parametrize("budget", ["up_to_5000", "no_limit"])
def test_every_quick_answer_gives_a_score(student, field, priorities, budget):
    add_known_program(field)
    body = student.full(every_quick_answer(field, priorities, budget=budget))
    assert (body["total"], body["filtered"]) == ({"ranked": 1, "unranked": 0}, [])


@pytest.mark.parametrize("field", FIELDS)
@pytest.mark.parametrize("priorities", PRIORITIES, ids="-".join)
def test_every_answer_of_the_full_quiz_with_a_budget_gives_a_score(student, field, priorities):
    add_known_program(field)
    body = student.full(every_quick_answer(field, priorities), every_full_answer(field))
    assert (body["total"], body["filtered"]) == ({"ranked": 1, "unranked": 0}, [])


def test_the_field_and_the_country_alone_give_no_score(student):
    """Why the document asks for the other facts: they are what makes the difference in the tests above."""
    add_university(1, program(1, {"quiz_field": "engineering"}), country="Austria")
    assert student.full(every_quick_answer("engineering", ["interests"]))["total"] == {"ranked": 0, "unranked": 1}


def test_our_tags_are_never_shown_as_facts(student):
    add_known_program("health_medicine")
    facts = facts_of(student.full({}))
    assert not {"quiz_field", *OUR_TAGS} & set(facts)
    shown = json.dumps(facts)
    assert not [option for option in ("health_medicine", "nursing_care", "biology", "experimenting", "with_sciences") if option in shown]

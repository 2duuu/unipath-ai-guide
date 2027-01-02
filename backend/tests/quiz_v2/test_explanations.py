"""Explanations of saved version 2 results: the same for every package, by rules only.

Contract: docs/decisions/0028-free-explanations.md, "Version 2". Whole answers are compared with what the quick quiz
gave, so points, answers or anything else that is added to one fails.
"""
import json
import logging

import pytest

from app.db.database import LLMUsageDB, ProgramDB, ProgramDetailDB, QuizResultDB, SessionLocal, UniversityDB
from app.llm.config import LLMSettings, get_llm_settings
from app.llm.provider import FakeProvider
from app.llm.service import get_llm_provider
from app.main import app
from tests.core.access_contract import FREE_TIERS, PAID_TIERS, fit_of, set_tier, sign_in
from tests.quiz_v2.comparison_contract import add_details
from tests.quiz_v2.helpers import add_university, ok, program
from tests.quiz_v2.test_scoring import EXAMPLE_DETAILS, EXAMPLE_QUICK

EXPLAIN = "/api/llm/explain-results"
REFUSED = {"detail": "This result cannot be explained"}
EXAMPLE_COST = 6000  # tuition and living costs in EXAMPLE_DETAILS
PRIVATE = "synthetic-private-answer"


@pytest.fixture
def provider():
    """Enabled, with every limit far away, so only the version can prevent a call."""
    fake = FakeProvider(["unused"])
    limits = dict.fromkeys(["free", *PAID_TIERS], 1_000_000)
    app.dependency_overrides[get_llm_provider] = lambda: fake
    app.dependency_overrides[get_llm_settings] = lambda: LLMSettings(
        enabled=True, base_url="https://llm.example.test/v1", model="synthetic", api_key="synthetic",
        monthly_token_limits=limits)
    yield fake
    app.dependency_overrides.clear()


@pytest.fixture
def explain(client, database, provider):
    """The answer about the newest saved result, after checking that no AI was used for it."""
    def request(account):
        with SessionLocal() as db:
            id = db.query(QuizResultDB.id).order_by(QuizResultDB.id.desc()).first()[0]
        response = client.post(EXPLAIN, json={"quiz_result_id": id}, headers=account)
        assert provider.requests == []
        with SessionLocal() as db:
            assert db.query(LLMUsageDB).count() == 0
        assert database.engine.pool.checkedout() == 0
        return response
    return request


@pytest.fixture
def explained(explain):
    """The universities of an accepted answer."""
    def request(account):
        body = ok(explain(account))
        assert (body["schema_version"], body["method"]) == ("2", "deterministic")
        return body["universities"]
    return request


def entries(quick, costs):
    """What the explanation says about each university of the quick quiz, by ID. `costs` are by program."""
    found = {}
    for match in [*quick["matches"], *quick["unranked"]]:
        best = match["best_program"]
        found[match["university_id"]] = {
            "rank": match["rank"], "university_id": match["university_id"], "university_name": match["university_name"],
            "status": "explained", "program": {key: best[key] for key in ("program_id", "program_name", "field")},
            **fit_of(match["components"]),
            "unknowns": [part["id"] for part in match["components"] if part["status"] == "unknown"],
            "grades": match["grades"], "notices": match["notices"],
            "yearly_cost_eur": costs.get(best["program_id"]), "sample_data": match["sample_data"],
        }
    return found


def without_program(rank, id, name, status):
    return {
        "rank": rank, "university_id": id, "university_name": name, "status": status, "program": None,
        "matches": [], "mismatches": [], "unknowns": [], "grades": None, "notices": [], "yearly_cost_eur": None,
        "sample_data": False,
    }


def replace_details(program_id, details):
    with SessionLocal() as db:
        db.query(ProgramDetailDB).filter_by(program_id=program_id).delete()
        db.commit()
    add_details(program_id, details)


# --- The answer ---


@pytest.mark.parametrize("sample", ["false", "true"])
def test_every_package_gets_exactly_what_the_quick_quiz_found(student, explain, monkeypatch, sample):
    """Two programs at the first university, much unknown at the second, more parts than are named at the third."""
    monkeypatch.setenv("QUIZ_SAMPLE_DATA", sample)  # the invented values of programs 1 to 4
    add_university(1, program(1, EXAMPLE_DETAILS), program(2, {**EXAMPLE_DETAILS, "subjects": [], "activities": []}))
    add_university(900, program(900, {"quiz_field": "computing_it", "subjects": ["art"], "activities": ["writing"],
                                      "published_level": {"ro_bac": "7_7.99"}}), country=None)
    add_university(901, program(901, {
        **EXAMPLE_DETAILS, "subjects": ["art"], "activities": ["writing"], "career_goals": [], "theory_practice": "pure_theory",
        "living_costs_eur": 90_000}), country="Germany")
    # As the page sends them, with questions that were not answered.
    answers = {**EXAMPLE_QUICK, "degree": "not_sure", "languages": [], "priorities": None}
    quick = student.quick(answers, headers=student.account)
    expected = entries(quick, {1: EXAMPLE_COST, 901: 91_000})
    assert set(expected) == {1, 900, 901} and expected[1]["program"]["program_id"] == 1
    assert (expected[1]["sample_data"], expected[900]["sample_data"]) == (sample == "true", False)
    assert expected[900]["unknowns"] == ["theory_practice", "career_goal", "cost", "country"]
    assert len(expected[901]["mismatches"]) == 3

    with SessionLocal() as db:
        id = db.query(QuizResultDB.id).scalar()
    for tier in [*FREE_TIERS, *PAID_TIERS]:
        set_tier(student.account, tier)
        assert ok(explain(student.account)) == {
            "schema_version": "2", "quiz_result_id": id, "method": "deterministic",
            "universities": sorted(expected.values(), key=lambda each: each["rank"]),
        }, tier


@pytest.mark.parametrize("answers, details, expected", [
    ({"budget": "up_to_10000"}, {"tuition_eur": {"eu_eea": 2000}, "living_costs_eur": 5000}, 7000),
    ({"budget": "up_to_10000"}, {"tuition_eur": {"eu_eea": 0}, "living_costs_eur": 0}, 0),
    ({"budget": "up_to_10000"}, {"tuition_eur": {"eu_eea": 2000.25}, "living_costs_eur": 5000.5}, 7000.75),
    ({"budget": "up_to_10000"}, {"tuition_eur": {"eu_eea": 2000}}, None),
    ({"budget": "up_to_10000"}, {"living_costs_eur": 5000}, None),
    ({"budget": "up_to_10000"}, {"tuition_eur": {"swiss": 2000}, "living_costs_eur": 5000}, None),
    ({"budget": "no_limit"}, {"tuition_eur": {"eu_eea": 2000}, "living_costs_eur": 5000}, None),
    ({}, {"tuition_eur": {"eu_eea": 2000}, "living_costs_eur": 5000}, None),
], ids=["known", "zero", "not rounded", "no living costs", "no tuition", "no fee for the citizenship", "no limit", "not asked"])
def test_the_yearly_cost_is_an_amount_or_unknown(student, explained, answers, details, expected):
    add_university(1, program(1, {"subjects": ["art"], **details}))
    account = sign_in("free")
    student.quick({"subjects": ["art"], **answers}, headers=account)
    [university] = explained(account)
    assert university["yearly_cost_eur"] == expected
    assert (university["yearly_cost_eur"] is None) == (expected is None)


# --- What matches and what does not (0018) ---


@pytest.mark.parametrize("cost, expected", [
    (5000, (["cost"], [])), (5500, (["cost"], [])), (5501, ([], ["cost"])), (6250, ([], ["cost"])), (6251, ([], ["cost"])),
], ids=["100%", "exactly 70%", "below 70%", "exactly 40%", "0%"])
def test_the_limits_of_what_matches_and_what_does_not(student, explained, cost, expected):
    add_university(1, program(1, {"tuition_eur": {"eu_eea": 0}, "living_costs_eur": cost}))
    student.quick({"budget": "up_to_5000"}, headers=student.account)
    [found] = explained(student.account)
    assert (found["matches"], found["mismatches"]) == expected


def test_a_part_in_between_is_in_neither_list(student, explained):
    add_university(1, program(1, {"subjects": ["art"]}))
    student.quick({"subjects": ["art", "music"]}, headers=student.account)
    [found] = explained(student.account)
    assert (found["matches"], found["mismatches"]) == ([], [])


def test_three_mismatches_are_named_those_with_most_missing_points_first(student, explained):
    """Missing: subjects 8, activities 6, career goal 4, country 4, and none of the points."""
    add_university(1, program(1, {"subjects": ["art"], "activities": ["writing"], "career_goals": ["industry"]}))
    student.quick({
        "subjects": ["music"], "activities": ["designing_creating"], "career_goal": "public_sector", "countries": ["DE"],
    }, headers=student.account)
    [found] = explained(student.account)
    assert (found["matches"], found["mismatches"]) == ([], ["subjects", "activities", "career_goal"])


def test_the_tests_own_rule_gives_the_documented_lists():
    """`fit_of` is what the answers above are compared with, so it is checked by hand here."""
    def scored(id, points, max_points):
        return {"id": id, "status": "scored", "points": points, "max_points": max_points}

    assert fit_of([
        scored("a", 7, 10), scored("b", 4, 10), scored("c", 5, 10), scored("d", 7, 7), scored("e", 9, 9), scored("f", 7, 8),
        scored("g", 0, 6), scored("h", 0, 9), scored("i", 1, 7), {"id": "j", "status": "unknown", "points": None, "max_points": 9},
    ]) == {"matches": ["e", "a", "d"], "mismatches": ["h", "b", "g"]}


def test_a_result_without_universities_has_an_empty_list(student, explained):
    account = sign_in("free")
    assert student.quick({"degree": "bachelor"}, headers=account)["matches"] == []
    assert explained(account) == []


# --- A catalog that changed since the quiz ---


def test_the_saved_order_stays_and_the_rest_is_of_todays_catalog(student, explained):
    account = sign_in("free")
    for id in (1, 2, 3):
        add_university(id, program(id, EXAMPLE_DETAILS))
    saved = student.quick(EXAMPLE_QUICK, headers=account)
    assert [match["university_id"] for match in saved["matches"]] == [1, 2, 3]

    replace_details(1, {**EXAMPLE_DETAILS, "subjects": ["art"], "living_costs_eur": 20_000})
    add_university(4, program(4, EXAMPLE_DETAILS))  # was not in the result
    with SessionLocal() as db:
        db.add(ProgramDB(id=5, university_id=3, name="Program 5", degree_level="bachelor", language="English"))
        db.commit()
    add_details(5, {**EXAMPLE_DETAILS, "subjects": ["mathematics", "physics"]})  # better than program 3

    today = student.quick(EXAMPLE_QUICK, headers=student.account)
    assert [match["university_id"] for match in today["matches"]] == [3, 2, 4, 1]
    found = entries(today, {1: 21_000, 2: EXAMPLE_COST, 5: EXAMPLE_COST})
    with SessionLocal() as db:  # the newest result is the free student's again
        db.query(QuizResultDB).filter(QuizResultDB.id > 1).delete()
        db.commit()
    assert explained(account) == [{**found[id], "rank": rank} for rank, id in enumerate((1, 2, 3), start=1)]


def test_a_university_that_cannot_be_explained_keeps_its_place(student, explained):
    account = student.account  # with the points, which the expected answer is made from
    for id in range(1, 6):
        add_university(id, program(id, EXAMPLE_DETAILS))
    quick = student.quick(EXAMPLE_QUICK, headers=account)
    assert [match["university_id"] for match in quick["matches"]] == [1, 2, 3, 4, 5]
    replace_details(1, {**EXAMPLE_DETAILS, "quiz_field": "law"})  # ruled out by the answers
    with SessionLocal() as db:
        db.query(ProgramDetailDB).filter(ProgramDetailDB.program_id.in_([2, 3])).delete()
        db.query(ProgramDB).filter_by(id=2).delete()
        db.query(ProgramDB).filter_by(id=3).delete()
        db.query(UniversityDB).filter_by(id=3).delete()
        db.query(UniversityDB).filter_by(id=5).update({"name": "Renamed"})
        db.commit()
    assert explained(account) == [
        without_program(1, 1, "University 1", "no_longer_matches"),
        without_program(2, 2, "University 2", "no_longer_matches"),
        without_program(3, None, "University 3", "not_in_catalog"),
        entries(quick, {4: EXAMPLE_COST})[4],
        without_program(5, None, "University 5", "not_in_catalog"),
    ]


def test_a_university_without_a_score_today_is_still_explained(student, explained):
    """Its program is not ruled out: we only know less about it."""
    account = sign_in("free")
    add_university(1, program(1, {"subjects": ["art"]}))
    answers = {"subjects": ["art"], "career_goal": "industry"}
    student.quick(answers, headers=account)
    replace_details(1, {})
    today = student.quick(answers)
    assert today["matches"] == []
    assert explained(account) == [{**entries(today, {})[1], "rank": 1}]


# --- Who and what is refused ---


@pytest.mark.parametrize("answers", [
    {"subjects": [PRIVATE]}, {PRIVATE: "bachelor"}, {"class_size": "small", "career_goal": PRIVATE}, {"grades": PRIVATE}, [PRIVATE], None,
], ids=["unknown option", "unknown question", "question of the full quiz", "wrong shape", "not an object", "missing"])
def test_answers_that_are_no_longer_accepted_are_refused_and_not_logged(student, explain, caplog, capfd, answers):
    account = sign_in("free")
    student.quick({"subjects": ["art"]}, headers=account)
    with SessionLocal() as db:
        db.query(QuizResultDB).one().quiz_answers = answers
        db.commit()
    with caplog.at_level(logging.DEBUG, logger="app"):
        response = explain(account)
    assert (response.status_code, response.json()) == (409, REFUSED)
    logged = "".join(f"{record.getMessage()} {record.exc_text}" for record in caplog.records if record.name.startswith("app"))
    assert PRIVATE not in logged + "".join(capfd.readouterr())


def test_accepted_answers_are_neither_logged_nor_returned(student, explain, caplog, capfd):
    account = sign_in("free")
    add_university(1, program(1, EXAMPLE_DETAILS))
    student.quick(EXAMPLE_QUICK, headers=account)
    with caplog.at_level(logging.DEBUG, logger="app"):
        body = ok(explain(account))
    logged = " ".join(record.getMessage() for record in caplog.records if record.name.startswith("app"))
    written = json.dumps(body) + logged + "".join(capfd.readouterr())
    for answer in ("up_to_10000", "8_8.99", "ro_bac", "solving_problems", "physics"):
        assert answer not in written, answer


def test_only_the_owner_gets_an_explanation(student, explain, client):
    add_university(1, program(1, EXAMPLE_DETAILS))
    student.quick(EXAMPLE_QUICK, headers=sign_in("free"))
    assert explain(None).status_code == 401
    # Another student's result is a missing one, also if it could not be explained.
    for answers in (EXAMPLE_QUICK, {"subjects": [PRIVATE]}):
        with SessionLocal() as db:
            db.query(QuizResultDB).one().quiz_answers = answers
            db.commit()
        response = explain(student.account)
        assert (response.status_code, response.json()) == (404, {"detail": "Quiz result not found"})
    assert client.post(EXPLAIN, json={"quiz_result_id": 0}, headers=student.account).status_code == 422

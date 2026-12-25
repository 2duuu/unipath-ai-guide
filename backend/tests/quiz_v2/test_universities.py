"""The quick quiz ranks universities by their best matching program.

Contract: docs/decisions/0017-quiz-v2-questions-and-scoring.md, "Universities in the quick quiz".
"""
import pytest

from tests.quiz_v2.contract import BEST_PROGRAM_KEYS, PARTS, SCORING_VERSION, UNIVERSITY_KEYS
from tests.quiz_v2.helpers import add_university, part, program, program_ids, university_ids

ART = {"subjects": ["art", "music"]}
ALL, HALF, NONE = {"subjects": ["art", "music"]}, {"subjects": ["art"]}, {"subjects": ["history"]}


def _best(results):
    return [result["best_program"]["program_id"] for result in results]


def test_the_shape_of_a_quick_quiz_response(student):
    details = {**ALL, "quiz_field": "arts_design"}
    add_university(7, program(3, details), program(4, HALF), name="Synthetic University", city="Iasi", country="Romania")
    add_university(8)
    body = student.quick(ART, student.account)
    assert set(body) == {
        "access", "profile_id", "profile_token", "match_type", "scoring_version", "matches", "unranked", "total",
        "without_programs", "filtered", "comparison", "snapshot"}
    assert (body["match_type"], body["scoring_version"]) == ("university", SCORING_VERSION)
    assert (body["comparison"], body["snapshot"]) == (None, None)
    [result] = body["matches"]
    assert set(result) == UNIVERSITY_KEYS and set(result["best_program"]) == BEST_PROGRAM_KEYS
    assert result["best_program"] == {
        "program_id": 3, "program_name": "Program 3", "degree_level": "bachelor", "field": "arts_design"}
    assert (result["university_id"], result["university_name"]) == (7, "Synthetic University")
    assert "Iasi" in result["university_location"] and "Romania" in result["university_location"]
    assert (result["rank"], result["match_score"], result["matching_programs"]) == (1, 100, 2)
    assert (result["coverage"], result["grades"]) == ({"known": 1, "answered": 1}, None)
    assert (result["notices"], result["sample_data"]) == ([], False)
    assert [component["id"] for component in result["components"]] == [name for name, *_ in PARTS]


def test_the_full_quizs_parts_are_not_asked_yet(student):
    add_university(1, program(1, {**ALL, "dorm": True, "class_size": "small", "city_population": 1}))
    [result] = student.quick(ART)["matches"]
    assert {c["id"] for c in result["components"] if c["status"] != "not_asked"} == {"subjects"}


def test_a_university_is_ranked_by_its_best_program(student):
    add_university(1, program(1, HALF), program(2, HALF))
    add_university(2, program(3, NONE), program(4, ALL))
    add_university(3, program(5, NONE))
    body = student.quick(ART)
    assert university_ids(body["matches"]) == [2, 1, 3]
    assert [result["match_score"] for result in body["matches"]] == [100, 50, 0]
    assert _best(body["matches"]) == [4, 1, 5]
    assert body["total"] == {"ranked": 3, "unranked": 0}


@pytest.mark.parametrize("many", [ALL, HALF], ids=["equal-programs", "weaker-programs"])
def test_many_programs_give_no_advantage(student, many):
    add_university(1, program(20, ALL))
    add_university(2, *[program(number, many) for number in range(1, 11)])
    body = student.quick(ART)
    assert university_ids(body["matches"]) == [1, 2]
    assert [result["matching_programs"] for result in body["matches"]] == [1, 10]
    assert body["matches"][1]["match_score"] == (100 if many is ALL else 50)


def test_equal_universities_are_ordered_by_coverage_then_university_id(student):
    answers = {**ART, "career_goal": "industry"}
    known = {**ALL, "career_goals": ["industry"]}
    # The lower university ID has the higher program ID.
    add_university(1, program(9, ALL))
    add_university(2, program(8, ALL))
    add_university(3, program(7, known))
    body = student.quick(answers)
    assert university_ids(body["matches"]) == [3, 1, 2]
    assert [result["rank"] for result in body["matches"]] == [1, 2, 3]


def test_the_best_of_equal_programs_has_more_coverage_then_the_lower_id(student):
    answers = {**ART, "career_goal": "industry"}
    add_university(1, program(1, ALL), program(3, {**ALL, "career_goals": ["industry"]}),
                   program(2, {**ALL, "career_goals": ["industry"]}))
    [result] = student.quick(answers)["matches"]
    assert result["best_program"]["program_id"] == 2


def test_a_ranked_program_represents_the_university_before_an_unranked_one(student):
    """Program 1 has no known part, program 2 is a bad match: the bad match is known."""
    add_university(1, program(1), program(2, NONE))
    body = student.quick(ART)
    assert _best(body["matches"]) == [2]
    assert (body["matches"][0]["match_score"], body["matches"][0]["matching_programs"]) == (0, 2)
    assert (body["unranked"], body["total"]) == ([], {"ranked": 1, "unranked": 0})


def test_a_university_with_only_unranked_programs_is_unranked(student):
    answers = {**ART, "career_goal": "industry", "activities": ["writing"]}
    goal = {"career_goals": ["industry"]}
    add_university(1, program(1), program(2))
    add_university(2, program(3), program(5, goal), program(4, goal))
    add_university(3, program(6))
    body = student.quick(answers)
    assert body["matches"] == []
    assert university_ids(body["unranked"]) == [2, 1, 3]
    assert _best(body["unranked"]) == [4, 1, 6]
    assert {(result["rank"], result["match_score"]) for result in body["unranked"]} == {(None, None)}
    assert body["total"] == {"ranked": 0, "unranked": 3}


def test_filtered_out_and_empty_universities_are_not_listed(student):
    add_university(1, program(1, ALL), program(2, ALL, degree_level="master"))
    add_university(2, program(3, ALL, degree_level="master"), program(4, degree_level="master"))
    add_university(3)
    add_university(4)
    body = student.quick({**ART, "degree": "bachelor"})
    assert university_ids(body["matches"]) == [1]
    assert (body["unranked"], body["matches"][0]["matching_programs"]) == ([], 1)
    assert body["total"] == {"ranked": 1, "unranked": 0}
    assert body["without_programs"] == 2  # not university 2, which has programs
    assert body["filtered"] == [{"filter": "degree", "removed": 3, "only": 3}]  # programs, not universities


def test_a_catalog_without_programs_has_no_results(student):
    add_university(1)
    body = student.quick(ART)
    assert (body["matches"], body["unranked"], body["without_programs"]) == ([], [], 1)


def test_at_most_five_ranked_and_ten_unranked_universities_are_returned(student):
    for number in range(1, 8):
        add_university(number, program(number, ALL))
    for number in range(11, 23):
        add_university(number, program(number))
    body = student.quick(ART)
    assert university_ids(body["matches"]) == [1, 2, 3, 4, 5]
    assert university_ids(body["unranked"]) == list(range(11, 21))
    assert body["total"] == {"ranked": 7, "unranked": 12}


def test_both_quizzes_agree(student):
    """A university's result is its best program's result in the full quiz with no new answers."""
    # 18, 14, 14 and 12 of 22 points for programs 2, 1, 4 and 3
    answers = {**ART, "grades": {"diploma": "ib", "range": "30_34"}, "countries": ["RO"], "priorities": ["location"],
               "languages": [{"language": "en", "level": "B2"}]}
    levels = {"published_level": {"ib": "35_39"}}
    add_university(1, program(1, {**HALF, **levels}), program(2, {**ALL, **levels}))
    add_university(2, program(3, {**ALL, **levels}), country="Germany")
    add_university(3, program(4, {**HALF, **levels, "language_level": "B1"}))
    universities, programs = student.quick(answers, student.account), student.full(answers)
    best = {result["program_id"]: result for result in programs["matches"]}
    assert _best(universities["matches"]) == [2, 4, 3]
    assert program_ids(programs["matches"]) == [2, 1, 4, 3]
    for result in universities["matches"]:
        same = best[result["best_program"]["program_id"]]
        for key in ("match_score", "coverage", "components", "grades", "notices", "sample_data"):
            assert result[key] == same[key], key
    assert part(universities["matches"][0], "grades")["points"] == 4

"""Each of the 16 parts, the total, the coverage and the order. Expected values are worked out by hand.

Contract: docs/decisions/0017-quiz-v2-questions-and-scoring.md, "Scoring".
"""
import pytest

from tests.quiz_v2.contract import ANALYTICAL, PARTS, PROGRAM_KEYS, RANGES, SCORING_VERSION, THEORY_PRACTICE
from tests.quiz_v2.helpers import add_university, only, part, program, program_ids

UNKNOWN, NOT_ASKED = "unknown", "not_asked"
POINTS = {name: points for name, _, points in PARTS}


def _component(student, name, quick, full, details, **columns):
    """One part of the only program's result."""
    university = {key: columns.pop(key) for key in ("city", "country", "size") if key in columns}
    add_university(1, program(1, details, **columns), **university)
    return part(only(student.full(quick, full)), name)


def _assert_part(component, expected):
    name = component["id"]
    if isinstance(expected, str):
        assert (component["status"], component["points"]) == (expected, None)
    else:
        assert component["status"] == "scored"
        assert component["points"] == pytest.approx(expected * POINTS[name])
    assert component["max_points"] == POINTS[name]


def _field(main, *others):
    return {"fields": {"options": [*others, main], "main": main}}


def _cases(*cases):
    """(name, expected, ...) becomes a named case."""
    return [pytest.param(expected, *rest, id=name) for name, expected, *rest in cases]


# --- Interests ---


@pytest.mark.parametrize("expected, fields, specialization, details", _cases(
    ("specialization-matches", 1, _field("computing_it"), "software", {"specializations": ["ai_data", "software"]}),
    ("another-specialization", 0.8, _field("computing_it"), "software", {"specializations": ["ai_data"]}),
    ("specialization-unknown", 0.8, _field("computing_it"), "software", {}),
    ("specialization-skipped", 0.8, _field("computing_it"), "not_sure", {"specializations": ["software"]}),
    ("main-field-chosen-last", 0.8, _field("computing_it", "law", "engineering"), None, {}),
    ("another-chosen-field", 0.6, _field("engineering", "computing_it"), None, {}),
    ("another-field-ignores-the-specialization", 0.6, _field("engineering", "computing_it"), "mechanical",
     {"specializations": ["software"]}),
    ("not-answered", NOT_ASKED, {}, None, {"specializations": ["software"]}),
))
def test_field(student, expected, fields, specialization, details):
    full = {"specialization": specialization} if fields else {}
    details = {"quiz_field": "computing_it", **details}
    _assert_part(_component(student, "field", fields, full, details), expected)


@pytest.mark.parametrize("ratings, expected", [
    ({}, NOT_ASKED),
    ({1: "high"}, 1),
    ({1: "medium"}, 0.6),
    ({1: "low"}, 0.3),
    ({2: "none"}, 0),
    ({1: "high", 2: "high"}, 1),
    ({1: "high", 2: "low"}, 0.65),
    ({1: "medium", 2: "none"}, 0.3),
], ids=lambda value: "-".join(value.values()) or "none-rated" if isinstance(value, dict) else "")
def test_courses(student, ratings, expected):
    """Only rated courses count, however many the program has."""
    add_university(1, program(1, {"subjects": ["history"]}, courses=[1, 2, 3, 4, 5]))
    answers = {f"course_interest_{number}": level for number, level in ratings.items()}
    _assert_part(part(only(student.full({"subjects": ["history"]}, answers)), "courses"), expected)


def test_rating_another_programs_course_does_not_count(student):
    add_university(1, program(1, {"subjects": ["history"]}, courses=[1]), program(2, {"subjects": ["history"]}, courses=[2]))
    results = student.full({"subjects": ["history"]}, {"course_interest_1": "none"})["matches"]
    assert program_ids(results) == [2, 1]
    _assert_part(part(results[0], "courses"), NOT_ASKED)
    _assert_part(part(results[1], "courses"), 0)


@pytest.mark.parametrize("expected, name, answer, details", _cases(
    ("all", 1, "subjects", ["art", "music"], {"subjects": ["music", "sport", "art"]}),
    ("two-of-three", 2 / 3, "subjects", ["art", "music", "history"], {"subjects": ["music", "sport", "art"]}),
    ("none", 0, "subjects", ["history"], {"subjects": ["music"]}),
    ("subjects-unknown", UNKNOWN, "subjects", ["history"], {}),
    ("no-subjects-is-known", 0, "subjects", ["history"], {"subjects": []}),
    ("subjects-not-asked", NOT_ASKED, "subjects", None, {"subjects": ["music"]}),
    ("no-activities-is-known", 0, "activities", ["writing"], {"activities": []}),
    ("half-the-activities", 0.5, "activities", ["writing", "experimenting"], {"activities": ["writing"]}),
    ("one-of-three-activities", 1 / 3, "activities", ["writing", "experimenting", "outdoors_nature"],
     {"activities": ["outdoors_nature", "helping_caring"]}),
    ("activities-unknown", UNKNOWN, "activities", ["writing"], {}),
    ("activities-not-asked", NOT_ASKED, "activities", None, {"activities": ["writing"]}),
    ("goal", 1, "career_goal", "industry", {"career_goals": ["public_sector", "industry"]}),
    ("another-goal", 0, "career_goal", "industry", {"career_goals": ["public_sector"]}),
    ("goal-unknown", UNKNOWN, "career_goal", "industry", {}),
    ("goal-not-asked", NOT_ASKED, "career_goal", "not_sure", {"career_goals": ["industry"]}),
))
def test_subjects_activities_and_career_goal(student, expected, name, answer, details):
    _assert_part(_component(student, name, {name: answer}, {}, details), expected)


@pytest.mark.parametrize("wanted, details, expected", [
    (["with_business"], {"combines": ["with_business", "with_sciences"]}, 1),
    (["with_business", "with_technology"], {"combines": ["with_business"]}, 0.5),
    (["with_technology"], {"combines": ["with_business"]}, 0),
    (["with_technology"], {}, UNKNOWN),
    (["no"], {"combines": ["with_business"]}, NOT_ASKED),
    (None, {"combines": ["with_business"]}, NOT_ASKED),
])
def test_combine_fields(student, wanted, details, expected):
    _assert_part(_component(student, "combine_fields", {}, {"combine_fields": wanted}, details), expected)


# --- Study style ---

# The score for pure_theory, mostly_theory, balanced, applied_science, industry_applications
STUDY_PREFERENCE = {
    "mostly_theory": [1, 1, 0.5, 0, 0],
    "mix": [0, 0.5, 1, 0.5, 0],
    "applied_projects": [0, 0, 0.5, 1, 1],
}


@pytest.mark.parametrize("answer, value, expected", [
    (answer, value, score) for answer, scores in STUDY_PREFERENCE.items() for value, score in zip(THEORY_PRACTICE, scores)])
def test_study_preference(student, answer, value, expected):
    component = _component(student, "theory_practice", {"study_preference": answer}, {}, {"theory_practice": value})
    _assert_part(component, expected)


@pytest.mark.parametrize("answer, value, expected", [
    (answer, value, {0: 1, 1: 0.5}.get(abs(first - second), 0))
    for first, answer in enumerate(THEORY_PRACTICE) for second, value in enumerate(THEORY_PRACTICE)])
def test_the_detailed_theory_answer_replaces_the_study_preference(student, answer, value, expected):
    quick = {**_field("natural_sciences_math"), "study_preference": "laboratory"}
    details = {"quiz_field": "natural_sciences_math", "theory_practice": value, "teaching_formats": ["laboratory"]}
    _assert_part(_component(student, "theory_practice", quick, {"theory_practice": answer}, details), expected)


@pytest.mark.parametrize("expected, quick, full, details, column", _cases(
    ("laboratory", 1, "laboratory", None, {"teaching_formats": ["self_paced", "laboratory"]}, None),
    ("no-laboratory", 0, "laboratory", None, {"teaching_formats": ["self_paced"]}, None),
    ("laboratory-unknown", UNKNOWN, "laboratory", None, {"theory_practice": "balanced"}, "balanced"),
    ("detailed-answer-skipped", 1, "mix", "not_sure", {"theory_practice": "balanced"}, None),
    ("from-the-old-column", 1, "mix", None, {}, "balanced"),
    ("the-new-value-wins", 0, "mix", None, {"theory_practice": "pure_theory"}, "balanced"),
    ("detailed-with-the-old-column", 0.5, "mix", "mostly_theory", {}, "balanced"),
    ("unknown", UNKNOWN, "mix", None, {}, None),
    ("not-asked", NOT_ASKED, None, None, {"theory_practice": "balanced"}, "balanced"),
))
def test_theory_and_practice_sources(student, expected, quick, full, details, column):
    quick = {**_field("natural_sciences_math"), "study_preference": quick}
    details = {"quiz_field": "natural_sciences_math", **details}
    component = _component(
        student, "theory_practice", quick, {"theory_practice": full}, details, theory_practice_balance=column)
    _assert_part(component, expected)


@pytest.mark.parametrize("answer, details, expected", [
    (["laboratory", "self_paced"], {"teaching_formats": ["self_paced", "case_studies"]}, 1),
    (["laboratory"], {"teaching_formats": ["self_paced"]}, 0),
    (["laboratory"], {}, UNKNOWN),
    (None, {"teaching_formats": ["self_paced"]}, NOT_ASKED),
])
def test_teaching_formats(student, answer, details, expected):
    _assert_part(_component(student, "teaching_formats", {}, {"teaching_formats": answer}, details), expected)


@pytest.mark.parametrize("answer, value, expected", [
    ("small", "small", 1), ("small", "medium", 0.5), ("small", "large", 0),
    ("medium", "small", 0.5), ("medium", "medium", 1), ("medium", "large", 0.5),
    ("large", "small", 0), ("large", "medium", 0.5), ("large", "large", 1),
    ("small", None, UNKNOWN), ("not_sure", "small", NOT_ASKED),
])
def test_class_size(student, answer, value, expected):
    details = {"class_size": value} if value else {}
    _assert_part(_component(student, "class_size", {}, {"class_size": answer}, details), expected)


# --- Career ---


@pytest.mark.parametrize("expected, main_field, answers, details", _cases(
    ("work-type", 1, "engineering", {"work_type": "design_innovation"}, {"work_types": ["design_innovation"]}),
    ("another-work-type", 0, "engineering", {"work_type": "design_innovation"}, {"work_types": ["research_development"]}),
    ("one-shared-industry", 1, "engineering", {"industries": ["finance_insurance", "public_services"]},
     {"industries": ["public_services", "healthcare_medtech"]}),
    ("average-of-two", 0.5, "engineering", {"work_type": "design_innovation", "industries": ["public_services"]},
     {"work_types": ["design_innovation"], "industries": ["healthcare_medtech"]}),
    ("average-only-over-known", 1, "engineering", {"work_type": "design_innovation", "industries": ["public_services"]},
     {"work_types": ["design_innovation"]}),
    ("nothing-known", UNKNOWN, "engineering", {"work_type": "design_innovation"}, {"industries": ["public_services"]}),
    ("nothing-answered", NOT_ASKED, "engineering", {}, {"work_types": ["design_innovation"]}),
    ("business-average", 2.5 / 3, "business_economics",
     {"environment": "startup", "analytical_creative": "balanced", "market": "global"},
     {"environments": ["startup"], "analytical_creative": "more_creative", "markets": ["global", "local"]}),
    ("another-market", 0, "business_economics", {"market": "regional"}, {"markets": ["global"]}),
    ("same-patient-contact", 1, "health_medicine", {"patient_contact": "high"}, {"patient_contact": "high"}),
    ("nearby-patient-contact", 0, "health_medicine", {"patient_contact": "high"}, {"patient_contact": "moderate"}),
    ("patient-contact-varies", NOT_ASKED, "health_medicine", {"patient_contact": "variable"}, {"patient_contact": "variable"}),
    ("patient-contact-varies-but-not-the-setting", 1, "health_medicine",
     {"patient_contact": "variable", "work_setting": "laboratory"},
     {"patient_contact": "high", "work_settings": ["laboratory"]}),
    ("work-setting", 0, "law", {"work_setting": "office"}, {"work_settings": ["with_people"]}),
))
def test_work_preferences(student, expected, main_field, answers, details):
    details = {"quiz_field": main_field, **details}
    _assert_part(_component(student, "work_preferences", _field(main_field), answers, details), expected)


@pytest.mark.parametrize("answer, value, expected", [
    ("highly_analytical", value, score) for value, score in zip(ANALYTICAL, [1, 0.5, 0, 0, 0])] + [
    ("balanced", value, score) for value, score in zip(ANALYTICAL, [0, 0.5, 1, 0.5, 0])])
def test_analytical_or_creative(student, answer, value, expected):
    details = {"quiz_field": "arts_design", "analytical_creative": value}
    component = _component(
        student, "work_preferences", _field("arts_design"), {"analytical_creative": answer}, details)
    _assert_part(component, expected)


@pytest.mark.parametrize("answer, value, expected", [
    ("yes_abroad", True, 1), ("yes_abroad", False, 0), ("yes_abroad", None, UNKNOWN),
    ("maybe", True, NOT_ASKED), ("no_home", True, NOT_ASKED), ("no_home", None, NOT_ASKED), ("not_sure", True, NOT_ASKED),
])
def test_work_abroad(student, answer, value, expected):
    details = {} if value is None else {"international_placements": value}
    _assert_part(_component(student, "work_abroad", {}, {"study_abroad_work": answer}, details), expected)


# --- Cost ---


def _costs(tuition, living):
    return {"tuition_eur": tuition if isinstance(tuition, dict) else {"eu_eea": tuition}, "living_costs_eur": living}


@pytest.mark.parametrize("budget, limit", [
    ("up_to_5000", 5000), ("up_to_10000", 10000), ("up_to_15000", 15000), ("up_to_25000", 25000)])
@pytest.mark.parametrize("percent, extra, expected", [
    (100, -1, 1), (100, 0, 1), (100, 1, 0.7), (110, 0, 0.7), (110, 1, 0.4), (125, 0, 0.4), (125, 1, 0),
], ids=["below", "exactly", "1-over", "10-percent", "more-than-10", "25-percent", "more-than-25"])
def test_cost_limits(student, budget, limit, percent, extra, expected):
    total = limit * percent // 100 + extra
    _assert_part(_component(student, "cost", {"budget": budget}, {}, _costs(1000, total - 1000)), expected)


@pytest.mark.parametrize("expected, budget, details", _cases(
    ("free-tuition", 1, "up_to_5000", _costs(0, 5000)),
    ("tuition-unknown", UNKNOWN, "up_to_5000", {"living_costs_eur": 9000}),
    ("living-costs-unknown", UNKNOWN, "up_to_5000", {"tuition_eur": {"eu_eea": 9000}}),
    ("no-limit", NOT_ASKED, "no_limit", _costs(1000, 1000)),
    ("not-answered", NOT_ASKED, None, _costs(1000, 1000)),
))
def test_cost_without_an_amount(student, expected, budget, details):
    _assert_part(_component(student, "cost", {"budget": budget}, {}, details), expected)


@pytest.mark.parametrize("citizenship, tuition, expected, assumed", [
    ("eu_eea", {"eu_eea": 1000, "swiss": 7000, "other": 9000}, 1, False),
    ("swiss", {"eu_eea": 7000, "swiss": 1000, "other": 9000}, 1, False),
    ("other", {"eu_eea": 1000, "swiss": 1000, "other": 9000}, 0, False),
    ("swiss", {"eu_eea": 1000, "other": 1000}, UNKNOWN, False),  # no other group's fee is used
    (None, {"eu_eea": 1000, "swiss": 9000, "other": 9000}, 1, True),
    ("not_sure", {"eu_eea": 9000, "swiss": 1000}, 0, True),
])
def test_the_fee_of_the_students_group(student, citizenship, tuition, expected, assumed):
    add_university(1, program(1, _costs(tuition, 4000)))
    result = only(student.full({"budget": "up_to_5000"}, {"citizenship": citizenship}))
    _assert_part(part(result, "cost"), expected)
    assert ("assumed_eu_fee" in result["notices"]) == assumed


@pytest.mark.parametrize("needed, details, expected", [
    (["dorm"], {"dorm": True}, 1),
    (["dorm"], {"dorm": False}, 0),
    (["dorm", "scholarship"], {"dorm": True, "scholarship": False}, 0.5),
    (["state_funded", "dorm", "scholarship"], {"state_funded": True, "dorm": True, "scholarship": False}, 2 / 3),
    (["dorm", "scholarship"], {"dorm": True}, 1),  # only the kinds with data
    (["dorm"], {"scholarship": True}, UNKNOWN),
    (["none"], {"dorm": True}, NOT_ASKED),
    (None, {"dorm": True}, NOT_ASKED),
])
def test_support(student, needed, details, expected):
    _assert_part(_component(student, "support", {}, {"support": needed}, details), expected)


# --- Location ---


@pytest.mark.parametrize("countries, country, expected", [
    (["DE", "RO"], "Romania", 1), (["DE"], "Romania", 0), (["DE"], "Germany", 1), (["AT"], "Austria", 1),
    (["HU"], "Hungary", 1), (["NL"], "Netherlands", 1), (["CH"], "Switzerland", 1), (["GB"], "United Kingdom", 1),
    (["RO"], None, UNKNOWN), (["anywhere"], "Romania", NOT_ASKED), (["anywhere"], None, NOT_ASKED),
    (None, "Romania", NOT_ASKED),
])
def test_country(student, countries, country, expected):
    _assert_part(_component(student, "country", {"countries": countries}, {}, {}, country=country), expected)


@pytest.mark.parametrize("kind, population, expected", [
    ("small_town", 99_999, 1), ("small_town", 100_000, 0),
    ("medium_city", 99_999, 0), ("medium_city", 100_000, 1), ("medium_city", 499_999, 1), ("medium_city", 500_000, 0),
    ("big_city", 499_999, 0), ("big_city", 500_000, 1),
    ("big_city", None, UNKNOWN), ("no_preference", 500_000, NOT_ASKED), ("no_preference", None, NOT_ASKED),
])
def test_city_size(student, kind, population, expected):
    details = {} if population is None else {"city_population": population}
    _assert_part(_component(student, "city", {}, {"place": {"kind": kind}}, details), expected)


@pytest.mark.parametrize("city, expected", [("Iasi", 1), ("Timisoara", 1), ("Cluj-Napoca", 0), (None, UNKNOWN)])
def test_specific_cities(student, city, expected):
    """The population is not needed, and does not replace an unknown city."""
    add_university(1, program(1, {"city_population": 400_000}), city=city)
    for number, name in enumerate(("Iasi", "Timisoara"), start=2):
        add_university(number, program(number), city=name)
    body = student.full({}, {"place": {"kind": "cities", "cities": ["Timisoara", "Iasi"]}})
    [result] = [r for r in [*body["matches"], *body["unranked"]] if r["program_id"] == 1]
    _assert_part(part(result, "city"), expected)


def test_both_spellings_of_bucharest_are_one_city(student):
    stored = {1: "Bucharest", 2: "Bucuresti", 3: "Iasi"}
    for number, city in stored.items():
        add_university(number, program(number), city=city)
    body = student.full({}, {"place": {"kind": "cities", "cities": ["Bucharest"]}})
    results = {result["program_id"]: result for result in [*body["matches"], *body["unranked"]]}
    for number, expected in {1: 1, 2: 1, 3: 0}.items():
        _assert_part(part(results[number], "city"), expected)
        assert results[number]["university_location"] == f"{stored[number]}, Romania"


# --- Grades ---


def _grades(diploma, position):
    return {"diploma": diploma, "range": RANGES[diploma][position]}


@pytest.mark.parametrize("diploma", RANGES)
@pytest.mark.parametrize("own, published, expected, level", [
    (0, 1, 1, "meets"), (1, 1, 1, "meets"), (2, 1, 0.5, "slightly_below"), (3, 1, 0.2, "below"), (3, 0, 0.2, "below"),
], ids=["better", "same", "one-lower", "two-lower", "three-lower"])
def test_grades(student, diploma, own, published, expected, level):
    details = {"published_level": {diploma: RANGES[diploma][published]}}
    add_university(1, program(1, details))
    result = only(student.full({"grades": _grades(diploma, own)}))
    _assert_part(part(result, "grades"), expected)
    assert result["grades"] == level


@pytest.mark.parametrize("expected, answer, details, level", _cases(
    ("another-diploma", UNKNOWN, _grades("ib", 0), {"published_level": {"ro_bac": "8_8.99"}}, "unknown"),
    ("no-level", UNKNOWN, _grades("ro_bac", 0), {}, "unknown"),
    ("diploma-other", NOT_ASKED, {"diploma": "other"}, {"published_level": {"ro_bac": "8_8.99"}}, None),
    ("not-answered", NOT_ASKED, None, {"published_level": {"ro_bac": "8_8.99"}}, None),
    ("own-diploma-of-two", 1, _grades("ib", 1), {"published_level": {"ro_bac": "9.5_10", "ib": "35_39"}}, "meets"),
))
def test_grades_are_compared_only_within_a_diploma(student, expected, answer, details, level):
    add_university(1, program(1, details))
    result = only(student.full({"grades": answer}))
    _assert_part(part(result, "grades"), expected)
    assert result["grades"] == level


# --- Old catalog columns ---


def test_no_other_old_column_is_used(student):
    """Nothing says where their values come from."""
    component_answers = {"class_size": "small", "teaching_formats": ["project_based"], "study_abroad_work": "yes_abroad"}
    add_university(
        1,
        program(1, avg_gpa=3.0, acceptance_rate=0.9, tuition_annual_eur=1000, teaching_format=["project_based"],
                international_opportunities="high", required_subjects=["mathematics"], strength_rating=9.0),
        size="small", tuition_annual_eur=1000, tuition_eu=1000, avg_gpa=3.0)
    quick = {"subjects": ["mathematics"], "budget": "up_to_5000", "grades": _grades("ro_bac", 0)}
    result = only(student.full(quick, component_answers))
    for name in ("subjects", "cost", "grades", "class_size", "teaching_formats", "work_abroad"):
        _assert_part(part(result, name), UNKNOWN)
    assert result["match_score"] is None


# --- The whole result ---

EXAMPLE_QUICK = {
    **_field("computing_it"), "subjects": ["mathematics", "physics"], "activities": ["solving_problems"],
    "career_goal": "industry", "study_preference": "mix", "grades": _grades("ro_bac", 2), "budget": "up_to_10000",
    "countries": ["RO"], "priorities": ["cost", "location"],
}
EXAMPLE_FULL = {
    "specialization": "software", "work_type": "design_innovation", "industries": ["finance_insurance"],
    "teaching_formats": ["laboratory"], "class_size": "small", "study_abroad_work": "yes_abroad",
    "combine_fields": ["no"], "place": {"kind": "big_city"}, "support": ["dorm"], "citizenship": "eu_eea",
}
EXAMPLE_DETAILS = {
    "quiz_field": "computing_it", "specializations": ["software"], "subjects": ["mathematics"],
    "activities": ["solving_problems"], "theory_practice": "balanced", "career_goals": ["industry"],
    "work_types": ["design_innovation"], "industries": ["public_services"], **_costs(1000, 5000),
    "city_population": 300_000, "published_level": {"ro_bac": "9_9.49"},
}


def test_the_design_documents_example(student):
    """63.5 of 80 points, based on 10 of 14 criteria (docs/quiz/quiz-v2-design.md, "Example")."""
    add_university(1, program(1, EXAMPLE_DETAILS))
    body = student.full(EXAMPLE_QUICK, EXAMPLE_FULL)
    [result] = body["matches"]
    assert result["match_score"] == pytest.approx(79.375)
    assert result["coverage"] == {"known": 10, "answered": 14}
    assert [(c["id"], c["status"], c["points"], c["max_points"]) for c in result["components"]] == [
        ("field", "scored", 20, 20), ("courses", NOT_ASKED, None, 10), ("subjects", "scored", 4, 8),
        ("activities", "scored", 6, 6), ("combine_fields", NOT_ASKED, None, 4), ("theory_practice", "scored", 5, 5),
        ("teaching_formats", UNKNOWN, None, 4), ("class_size", UNKNOWN, None, 3), ("career_goal", "scored", 4, 4),
        ("work_preferences", "scored", 2.5, 5), ("work_abroad", UNKNOWN, None, 3), ("cost", "scored", 12, 12),
        ("support", UNKNOWN, None, 6), ("country", "scored", 6, 6), ("city", "scored", 0, 6), ("grades", "scored", 4, 8),
    ]


def test_the_shape_of_a_full_quiz_response(student):
    details = program(1, EXAMPLE_DETAILS, language="English, Romanian")
    add_university(1, details, name="Synthetic University", city="Iasi", country="Romania")
    body = student.full(EXAMPLE_QUICK, EXAMPLE_FULL)
    assert set(body) == {
        "access", "profile_id", "match_type", "scoring_version", "matches", "unranked", "total", "filtered", "comparison", "snapshot"}
    assert (body["match_type"], body["scoring_version"]) == ("program", SCORING_VERSION)
    # Their contents: test_comparison.py
    assert (type(body["comparison"]), type(body["snapshot"])) == (dict, str)
    assert (body["total"], body["unranked"], body["filtered"]) == ({"ranked": 1, "unranked": 0}, [], [])
    [result] = body["matches"]
    assert set(result) == PROGRAM_KEYS
    assert [(c["id"], c["group"]) for c in result["components"]] == [(name, group) for name, group, _ in PARTS]
    assert all(set(c) == {"id", "group", "points", "max_points", "status"} for c in result["components"])
    assert {key: result[key] for key in ("program_id", "program_name", "university_name", "degree_level",
                                         "duration_years", "language", "field", "rank", "notices", "sample_data")} == {
        "program_id": 1, "program_name": "Program 1", "university_name": "Synthetic University",
        "degree_level": "bachelor", "duration_years": 3, "language": "English, Romanian", "field": "computing_it", "rank": 1, "notices": [],
        "sample_data": False,
    }
    assert "Iasi" in result["university_location"] and "Romania" in result["university_location"]


@pytest.mark.parametrize("priorities", [
    [], ["interests"], ["study_style"], ["career"], ["cost"], ["location"], ["interests", "career"]],
    ids=lambda value: "-".join(value) or "none")
def test_priorities_multiply_their_groups(student, priorities):
    add_university(1, program(1, EXAMPLE_DETAILS))
    [result] = student.full({**EXAMPLE_QUICK, "priorities": priorities}, EXAMPLE_FULL)["matches"]
    for component, (name, group, points) in zip(result["components"], PARTS):
        assert component["max_points"] == points * (1.5 if group in priorities else 1), name
    scored = [c for c in result["components"] if c["status"] == "scored"]
    earned, possible = sum(c["points"] for c in scored), sum(c["max_points"] for c in scored)
    assert result["match_score"] == pytest.approx(100 * earned / possible)
    # Points earned and possible in each group of the example, without a multiplier
    groups = {"interests": (30, 34), "study_style": (5, 5), "career": (6.5, 9), "cost": (8, 8), "location": (4, 8),
              "grades": (4, 8)}
    factors = {group: 1.5 if group in priorities else 1 for group in groups}
    expected = 100 * sum(groups[g][0] * factors[g] for g in groups) / sum(groups[g][1] * factors[g] for g in groups)
    assert result["match_score"] == pytest.approx(expected)


def test_the_score_is_not_rounded(student):
    add_university(1, program(1, {"subjects": ["art"]}))
    [result] = student.full({"subjects": ["art", "music", "history"]})["matches"]
    assert result["match_score"] == pytest.approx(100 / 3, abs=1e-9)


# --- Coverage ---


@pytest.mark.parametrize("answers, details, ranked, coverage", [
    # subjects 8 known, grades 8 unknown: exactly half
    ({"subjects": ["art"], "grades": _grades("ib", 0)}, {"subjects": ["art"]}, True, (1, 2)),
    # 8 of 20 points
    ({"subjects": ["art"], "grades": _grades("ib", 0), "career_goal": "industry"}, {"subjects": ["art"]}, False, (1, 3)),
    # One part of three, but 8 of 16 points: points decide, not the number of parts
    ({"subjects": ["art"], "career_goal": "industry", "countries": ["RO"]}, {"subjects": ["art"]}, True, (1, 3)),
    # 8 of 20 points. With the multiplier it would be 12 of 24.
    ({"subjects": ["art"], "grades": _grades("ib", 0), "career_goal": "industry", "priorities": ["interests"]},
     {"subjects": ["art"]}, False, (1, 3)),
    # 8 of 16 points. With the multiplier it would be 8 of 20.
    ({"subjects": ["art"], "budget": "up_to_5000", "priorities": ["cost"]}, {"subjects": ["art"]}, True, (1, 2)),
    ({"subjects": ["art"]}, {}, False, (0, 1)),
], ids=["exactly-half", "below-half", "points-not-parts", "multiplier-does-not-help", "multiplier-does-not-hurt", "nothing-known"])
def test_a_program_needs_half_of_the_answered_points(student, answers, details, ranked, coverage):
    add_university(1, program(1, details), country=None)
    body = student.full(answers)
    result = only(body)
    assert result["coverage"] == dict(zip(("known", "answered"), coverage))
    assert body["total"] == {"ranked": int(ranked), "unranked": int(not ranked)}
    assert bool(body["matches"]) == ranked
    if ranked:
        assert (result["rank"], result["match_score"]) == (1, pytest.approx(100))
    else:
        assert (result["rank"], result["match_score"]) == (None, None)
        assert len(result["components"]) == len(PARTS)


@pytest.mark.parametrize("quick, full", [
    ({}, {}),
    ({"degree": "bachelor", "languages": [{"language": "en", "level": "native"}], "priorities": ["cost"]}, {}),
    ({"budget": "no_limit", "countries": ["anywhere"], "grades": {"diploma": "other"}},
     {"support": ["none"], "combine_fields": ["no"], "place": {"kind": "no_preference"}, "citizenship": "other"}),
], ids=["nothing", "only-filters-and-priorities", "only-answers-that-do-not-count"])
def test_without_a_scored_answer_no_program_is_ranked(student, quick, full):
    add_university(1, program(2, EXAMPLE_DETAILS), program(1, EXAMPLE_DETAILS))
    body = student.full(quick, full)
    assert body["matches"] == []
    assert program_ids(body["unranked"]) == [1, 2]
    assert body["total"] == {"ranked": 0, "unranked": 2}
    for result in body["unranked"]:
        assert result["coverage"] == {"known": 0, "answered": 0}
        assert {component["status"] for component in result["components"]} == {NOT_ASKED}


# --- Order ---


def test_results_are_ordered_by_score_then_coverage_then_id(student):
    answers = {"subjects": ["art", "music"], "activities": ["writing"], "career_goal": "industry"}
    full = {"subjects": ["art", "music"], "activities": ["writing"], "career_goals": ["industry"]}
    without_goal = {key: full[key] for key in ("subjects", "activities")}
    # The higher program IDs belong to the lower university ID, which must not matter.
    add_university(1, program(9, without_goal), program(6, full), program(5, {"subjects": ["art", "music"]}))
    add_university(2, program(3, without_goal), program(4, full), program(2, {**full, "subjects": ["art"]}))
    body = student.full(answers)
    # 4 and 6 know 3 of 3 parts, 3 and 9 know 2 of 3, 2 earns 14 of 18 points, and 5 knows only 8 of 18.
    assert program_ids(body["matches"]) == [4, 6, 3, 9, 2]
    assert [result["rank"] for result in body["matches"]] == [1, 2, 3, 4, 5]
    assert [result["match_score"] for result in body["matches"]] == pytest.approx([100, 100, 100, 100, 100 * 14 / 18])
    assert program_ids(body["unranked"]) == [5]


def test_unranked_programs_are_ordered_by_coverage_then_id(student):
    answers = {"subjects": ["art"], "activities": ["writing"], "career_goal": "industry", "grades": _grades("ib", 0)}
    one, two = {"career_goals": ["industry"]}, {"activities": ["writing"], "career_goals": ["industry"]}
    add_university(1, program(1), program(2, one), program(3, two), program(4, two), program(5, one), program(6))
    body = student.full(answers)
    assert body["matches"] == []
    assert program_ids(body["unranked"]) == [3, 4, 2, 5, 1, 6]


def test_at_most_ten_programs_of_each_list_are_returned(student):
    add_university(1, *[program(number, {"subjects": ["art"]}) for number in range(1, 13)],
                   *[program(number) for number in range(21, 34)])
    body = student.full({"subjects": ["art"]})
    assert body["total"] == {"ranked": 12, "unranked": 13}
    assert program_ids(body["matches"]) == list(range(1, 11))
    assert program_ids(body["unranked"]) == list(range(21, 31))


def test_the_same_answers_give_the_same_results(student):
    for number in range(1, 6):
        add_university(number, program(number, EXAMPLE_DETAILS))
    first, second = (student.full(EXAMPLE_QUICK, EXAMPLE_FULL) for _ in range(2))
    assert first["matches"] == second["matches"]


# --- Contrasting students ---

LABORATORY = {
    "quiz_field": "natural_sciences_math", "subjects": ["chemistry", "biology"], "activities": ["experimenting"],
    "career_goals": ["research_academia"], "teaching_formats": ["laboratory"], "city_population": 60_000,
}
COMPANY = {
    "quiz_field": "business_economics", "subjects": ["economics", "mathematics"], "activities": ["persuading_leading"],
    "career_goals": ["entrepreneurship"], "teaching_formats": ["case_studies"], "city_population": 900_000,
}


@pytest.mark.parametrize("answers, place, order", [
    ({"subjects": ["chemistry"], "activities": ["experimenting"], "career_goal": "research_academia",
      "study_preference": "laboratory"}, "small_town", [1, 2]),
    ({"subjects": ["economics"], "activities": ["persuading_leading"], "career_goal": "entrepreneurship"}, "big_city", [2, 1]),
], ids=["researcher", "founder"])
def test_contrasting_students_get_opposite_orders(student, answers, place, order):
    add_university(1, program(1, LABORATORY), program(2, COMPANY))
    both = {"fields": {"options": ["natural_sciences_math", "business_economics"], "main": "natural_sciences_math"}}
    body = student.full({**both, **answers}, {"place": {"kind": place}})
    assert program_ids(body["matches"]) == order


@pytest.mark.parametrize("priority, order", [("cost", [1, 2]), ("interests", [2, 1])])
def test_a_priority_can_change_the_order(student, priority, order):
    """Cheap but one of two subjects, against all subjects at 25% over the budget:
    cost first 12 + 4 of 20 against 4.8 + 8, interests first 8 + 6 of 20 against 3.2 + 12."""
    add_university(1, program(1, {"subjects": ["art"], **_costs(0, 5000)}),
                   program(2, {"subjects": ["art", "music"], **_costs(0, 6250)}))
    body = student.full({"subjects": ["art", "music"], "budget": "up_to_5000", "priorities": [priority]})
    assert program_ids(body["matches"]) == order
    expected = {"cost": [80, 64], "interests": [76, 70]}[priority]
    assert [result["match_score"] for result in body["matches"]] == pytest.approx(expected)

"""The comparison data that the full quiz returns with its results.

Contract: "Program comparison and exports" in docs/contracts.md. The points are worked out by
hand from docs/decisions/0011-full-quiz-scoring.md.
"""
import json
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from sqlalchemy import null

from app.core import security
from app.db.database import CourseDB, ProgramDB, SessionLocal, StudentProfileDB
from tests.core.quiz_profile_tokens import HEADER
from tests.core.test_full_quiz_style_location import FIT, MISFIT, STEM, _add, site  # noqa: F401
from tests.core.test_full_quiz_without_field import _as_answers, _quick_quiz

COMPONENTS = [
    ("field", 25), ("academic", 18), ("courses", 16), ("study_preferences", 15), ("budget", 6),
    ("learning_style", 6), ("interdisciplinary", 5), ("international", 5), ("location", 4),
]
PROGRAM_KEYS = {
    "rank", "program_id", "program_name", "university_id", "university_name", "field", "match_score",
    "components", "strengths", "weaknesses", "facts", "official_url",
}
ALWAYS_UNKNOWN = {"tuition_annual_eur", "accommodation_monthly_eur", "faculty", "university_type"}
# Distinctive catalog values that must stay out of the comparison, the snapshot and the exports.
HIDDEN_PROGRAM = {"avg_gpa": 3.4567, "acceptance_rate": 0.12345, "strength_rating": 9.8765}
HIDDEN_UNIVERSITY = {"national_rank": 987123, "international_rank": 987124, "avg_gpa": 3.4568, "acceptance_rate": 0.12346}
HIDDEN_WORDS = ["safety", "target", "reach", "match_type", "acceptance", "gpa", "strength_rating", "national_rank",
                "international_rank", "admission"]


def submit_full_quiz(client, quick=None, full=None):
    """Take both quizzes and return the whole response of the full quiz."""
    headers = _quick_quiz(client, quick or {})
    response = client.post("/api/submit/extended", json={"answers": _as_answers(full or {})}, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def compared(body):
    assert "comparison" in body, "the full quiz response has no comparison"
    return body["comparison"]["programs"]


def assert_nothing_hidden_is_shown(value):
    text = json.dumps(value).lower()
    values = [*HIDDEN_PROGRAM.values(), *HIDDEN_UNIVERSITY.values()]
    assert [item for item in [*HIDDEN_WORDS, *map(str, values)] if item in text] == []


def _points(value):
    return pytest.approx(value, abs=1e-6)


# --- Components, strengths and weaknesses ---


def case(component, points, status, note=None, program=None, quick=None, full=None, university=None, courses=0,
         strengths=(), weaknesses=()):
    """One program and one student. Strengths and weaknesses are all the program has, except
    for `field_interest`, which every program in a chosen field has."""
    return locals()


def course(number):
    return f"course_interest_{number}"


NEUTRAL, SCORED, NOT_SCORED = "neutral", "scored", "not_scored"
PLAN = "international_plans"
CROSS = "stem_interdisciplinary"
CASES = {
    "field: skipped": case("field", 12.5, NEUTRAL, "no_answer"),
    "field: skipped, highly rated program": case(
        "field", 15, NEUTRAL, "no_answer", program={"strength_rating": 9}),
    "field: skipped, blank specialization": case("field", 12.5, NEUTRAL, "no_answer", full={"generic_focus": ""}),
    "field: only a matching specialization": case("field", 25, SCORED, full={"generic_focus": "synthetic"}),
    "field: only another specialization": case("field", 12.5, SCORED, full={"generic_focus": "astronomy"}),
    "field: chosen": case("field", 17.5, SCORED, quick=STEM),

    "academic: no grades": case("academic", 0, NOT_SCORED, "no_answer", program={"avg_gpa": 3.4}),
    "academic: no grades and no average": case("academic", 0, NOT_SCORED, "no_answer"),
    "academic: no average": case("academic", 9, NEUTRAL, "no_data", quick={"academic_level": "excellent"}),
    "academic: best": case(
        "academic", 18, SCORED, "unverified_figure", program={"avg_gpa": 3.4}, quick={"academic_level": "excellent"}),
    "academic: worst": case(
        "academic", 3.6, SCORED, "unverified_figure", program={"avg_gpa": 3.4},
        quick={"academic_level": "below_average"}),

    "courses: no courses": case("courses", 8, NEUTRAL, "no_data"),
    "courses: only another program's course rated": case("courses", 8, NEUTRAL, "no_data", full={course(99): "high"}),
    "courses: none rated": case("courses", 8, NEUTRAL, "no_answer", courses=2),
    "courses: one high of two": case(
        "courses", 16, SCORED, courses=2, full={course(1): "high"}, strengths=[("course_interest", {"count": 1})]),
    "courses: two high and one none": case(
        "courses", 32 / 3, SCORED, courses=3, full={course(1): "none", course(2): "high", course(3): "high"},
        strengths=[("course_interest", {"count": 2})]),
    "courses: medium": case("courses", 9.6, SCORED, courses=1, full={course(1): "medium"}),
    "courses: medium and none": case("courses", 4.8, SCORED, courses=2, full={course(1): "medium", course(2): "none"}),
    "courses: low": case(
        "courses", 4.8, SCORED, courses=1, full={course(1): "low"}, weaknesses=[("course_low_interest", {})]),
    "courses: none": case(
        "courses", 0, SCORED, courses=1, full={course(1): "none"}, weaknesses=[("course_low_interest", {})]),

    "study_preferences: skipped": case("study_preferences", 7.5, NEUTRAL, "no_answer"),
    "study_preferences: no class size preference": case(
        "study_preferences", 7.5, NEUTRAL, "no_answer", full={"class_size": "no_preference"}),
    "study_preferences: only a teaching format": case(
        "study_preferences", 7.5, NEUTRAL, "no_answer", full={"teaching_format": ["project_based"]}),
    "study_preferences: career focus": case(
        "study_preferences", 9.3, SCORED, "partly_estimated", quick={"career_focus": "industry"}),
    "study_preferences: career focus with the middle value": case(
        "study_preferences", 7.5, SCORED, "partly_estimated", quick={"career_focus": "public_sector"}),
    "study_preferences: class size": case(
        "study_preferences", 6.9, SCORED, "partly_estimated", full={"class_size": "small"}),
    "study_preferences: theory and practice": case(
        "study_preferences", 9, SCORED, "partly_estimated", program={"theory_practice_balance": "balanced"},
        quick=STEM, full={"stem_theory_practice": "balanced"}),
    "study_preferences: below 70%": case(
        "study_preferences", 9.9, SCORED, "partly_estimated", quick={"career_focus": "industry"},
        full={"class_size": "medium"}),
    "study_preferences: above 70%": case(
        "study_preferences", 10.8, SCORED, "partly_estimated", quick={"career_focus": "industry"},
        full={"class_size": "large"}, strengths=[("study_preferences", {})]),

    "budget: skipped": case("budget", 0, NOT_SCORED, "no_budget_limit"),
    "budget: no limit": case("budget", 0, NOT_SCORED, "no_budget_limit", quick={"budget_level": "no_limit"}),
    "budget: low": case("budget", 6, SCORED, "unverified_figure", quick={"budget_level": "low"}),

    "learning_style: skipped": case(
        "learning_style", 3, NEUTRAL, "no_answer", program={"theory_practice_balance": "balanced"}),
    "learning_style: skipped and no balance": case("learning_style", 3, NEUTRAL, "no_answer"),
    "learning_style: no balance": case(
        "learning_style", 3, NEUTRAL, "no_data", quick={"learning_style": "practical"}),
    "learning_style: full match": case(
        "learning_style", 6, SCORED, program={"theory_practice_balance": "mostly_theory"},
        quick={"learning_style": "theoretical"}, strengths=[("study_style", {"style": "theoretical"})]),
    "learning_style: half match": case(
        "learning_style", 3, SCORED, program={"theory_practice_balance": "balanced"},
        quick={"learning_style": "practical"}),
    "learning_style: laboratory": case(
        "learning_style", 4.5, SCORED, program={"theory_practice_balance": "applied_science"},
        quick={"learning_style": "lab_experimental"}),
    "learning_style: mismatch": case(
        "learning_style", 0, SCORED, program={"theory_practice_balance": "applied_science"},
        quick={"learning_style": "theoretical"}, weaknesses=[("study_style_mismatch", {})]),

    "interdisciplinary: skipped": case("interdisciplinary", 2.5, NEUTRAL, "no_answer", quick=STEM),
    "interdisciplinary: no interest": case(
        "interdisciplinary", 2.5, NEUTRAL, "no_answer", quick=STEM, full={CROSS: ["no_interdisciplinary"]}),
    "interdisciplinary: full match": case(
        "interdisciplinary", 5, SCORED, program={"name": "Business program"}, quick=STEM,
        full={CROSS: ["stem_business"]}, strengths=[("interdisciplinary", {})]),
    "interdisciplinary: partial match": case(
        "interdisciplinary", 3, SCORED, quick=STEM, full={CROSS: ["stem_business"]}),
    "interdisciplinary: mismatch": case(
        "interdisciplinary", 1, SCORED, quick=STEM, full={CROSS: ["multiple_stem"]},
        weaknesses=[("interdisciplinary_mismatch", {})]),

    "international: no data": case("international", 3, NEUTRAL, "no_data", full={PLAN: "yes_abroad"}),
    "international: skipped and no data": case("international", 3, NEUTRAL, "no_data"),
    "international: undecided and no data": case("international", 3, NEUTRAL, "no_data", full={PLAN: "undecided"}),
    **{
        f"international: {answer or 'skipped'}": case(
            "international", 3, NEUTRAL, "no_answer", program={"international_opportunities": "high"},
            full={PLAN: answer} if answer else {})
        for answer in (None, "maybe", "undecided")
    },
    **{
        f"international: {answer}, {level}": case(
            "international", points, SCORED, program={"international_opportunities": level}, full={PLAN: answer},
            strengths=[("international", {})] if points == 5 else (),
            weaknesses=[("international_mismatch", {})] if points == 1.5 else ())
        for answer, level, points in [
            ("yes_abroad", "high", 5), ("yes_abroad", "medium", 3.5), ("yes_abroad", "low", 1.5),
            ("no_romania", "low", 5), ("no_romania", "medium", 2.5), ("no_romania", "high", 1.5),
        ]
    },

    "location: skipped": case("location", 2, NEUTRAL, "no_answer"),
    "location: skipped and no country": case("location", 2, NEUTRAL, "no_answer", university={"country": null()}),
    "location: no country": case(
        "location", 2, NEUTRAL, "no_data", university={"country": null()}, quick={"location_preference": "romania"}),
    "location: no preference": case("location", 4, SCORED, quick={"location_preference": "no_preference"}),
    "location: match": case(
        "location", 4, SCORED, quick={"location_preference": "romania"},
        strengths=[("location", {"location": "romania"})]),
    "location: match abroad": case(
        "location", 4, SCORED, university={"country": "Germany"}, quick={"location_preference": "europe_abroad"},
        strengths=[("location", {"location": "europe_abroad"})]),
    "location: mismatch": case(
        "location", 0, SCORED, quick={"location_preference": "outside_europe"},
        weaknesses=[("location_mismatch", {})]),
}


def _codes(items):
    assert all(set(item) == {"code", "params"} for item in items)
    return [(item["code"], item["params"]) for item in items]


@pytest.mark.parametrize("name", CASES)
def test_component_and_its_strong_and_weak_points(site, name):
    given = CASES[name]
    quick = given["quick"] or {}
    courses = [CourseDB(id=number, name=f"Synthetic course {number}") for number in range(1, given["courses"] + 1)]
    _add(university=given["university"], courses=courses, **(given["program"] or {}))

    body = submit_full_quiz(site, quick, given["full"])
    [program] = compared(body)

    assert [(part["id"], part["max_points"]) for part in program["components"]] == COMPONENTS
    assert all(set(part) == {"id", "points", "max_points", "status", "note"} for part in program["components"])
    assert all(0 <= part["points"] <= part["max_points"] for part in program["components"])
    assert sum(part["points"] for part in program["components"]) == _points(program["match_score"])
    assert program["match_score"] == body["matches"][0]["match_score"]

    [part] = [part for part in program["components"] if part["id"] == given["component"]]
    assert (part["status"], part["note"], part["points"]) == (given["status"], given["note"], _points(given["points"]))
    chosen = [("field_interest", {"field": "stem"})] if "fields_of_interest" in quick else []
    assert _codes(program["strengths"]) == [*chosen, *given["strengths"]]
    assert _codes(program["weaknesses"]) == list(given["weaknesses"])


FIT_STRENGTHS = [
    ("field_interest", {"field": "stem"}), ("course_interest", {"count": 1}), ("study_preferences", {}),
    ("study_style", {"style": "practical"}), ("interdisciplinary", {}), ("international", {}),
    ("location", {"location": "romania"}),
]
MISFIT_WEAKNESSES = [
    ("course_low_interest", {}), ("study_style_mismatch", {}), ("interdisciplinary_mismatch", {}),
    ("international_mismatch", {}), ("location_mismatch", {}),
]


@pytest.mark.parametrize("profile, strengths, weaknesses", [
    (FIT, FIT_STRENGTHS, []), (MISFIT, FIT_STRENGTHS[:1], MISFIT_WEAKNESSES),
], ids=["best", "worst"])
def test_all_strong_and_weak_points_in_order_without_grades_or_budget(site, profile, strengths, weaknesses):
    program, quick, full, score = profile
    _add("Data and business program", avg_gpa=3.4, teaching_format=["project_based"],
         international_opportunities="high", courses=[CourseDB(id=1, name="Synthetic course")], **program)

    [found] = compared(submit_full_quiz(site, {**STEM, **quick}, full))

    assert found["match_score"] == _points(score)
    assert _codes(found["strengths"]) == strengths
    assert _codes(found["weaknesses"]) == weaknesses


def test_no_location_preference_and_no_country_keeps_its_points_and_is_not_a_strength(site):
    _add(university={"country": null()})
    [program] = compared(submit_full_quiz(site, {"location_preference": "no_preference"}))
    assert program["components"][-1]["points"] == _points(4)
    assert program["strengths"] == program["weaknesses"] == []


# --- Facts ---


def _fact(value):
    return {
        "value": value, "status": "unknown" if value is None else "not_verified",
        "source_url": None, "retrieved_at": None, "academic_year": None,
    }


UNIVERSITY = {"city": "Iasi", "type": "public"}
PROGRAM = {"degree_level": "Bachelor", "duration_years": 3, "language": "English", "theory_practice_balance": "balanced"}
FACTS = {
    "city": "Iasi", "degree_level": "bachelor", "duration_years": 3, "teaching_language": "English",
    "ownership": "public", "theory_practice_balance": "balanced", **dict.fromkeys(ALWAYS_UNKNOWN),
}


@pytest.mark.parametrize("university, program, changed", [
    ({}, {}, {}),
    ({"type": "private"}, {}, {"ownership": "private"}),
    ({"type": None}, {}, {"ownership": None}),
    ({"type": "research"}, {}, {"ownership": None}),
    ({"city": None}, {}, {"city": None}),
    ({"city": " "}, {}, {"city": None}),
    ({}, {"duration_years": None}, {"duration_years": None}),
    ({}, {"duration_years": 0}, {"duration_years": None}),
    ({}, {"language": None}, {"teaching_language": None}),
    ({}, {"language": ""}, {"teaching_language": None}),
    ({}, {"theory_practice_balance": None}, {"theory_practice_balance": None}),
], ids=lambda value: ",".join(f"{key}={item!r}" for key, item in value.items()) or "-")
def test_all_ten_facts_with_missing_values_unknown(site, university, program, changed):
    """The program and its university have tuition figures, which have no source."""
    _add(university={**UNIVERSITY, **university}, **{**PROGRAM, **program})
    [found] = compared(submit_full_quiz(site))
    assert found["facts"] == {key: _fact(value) for key, value in {**FACTS, **changed}.items()}


@pytest.mark.parametrize("website, expected", [
    ("https://example.com/ro/", "https://example.com/ro/"),
    ("http://example.com", "http://example.com"),
    *[(bad, None) for bad in (
        None, "", "www.example.com", "//example.com", "ftp://example.com", "javascript:alert(1)",
        " javascript:alert('https://example.com')", "data:text/html,https://example.com")],
])
def test_official_url_is_a_web_address_or_null(site, website, expected):
    _add(university={"website": website})
    [program] = compared(submit_full_quiz(site))
    assert program["official_url"] == expected


# --- The whole response ---


@pytest.fixture
def twelve_programs(site):
    """More than the 10 that the results show; those with the same balance tie."""
    for number in range(1, 13):
        _add(f"Synthetic program {number}", university={**UNIVERSITY, **HIDDEN_UNIVERSITY}, **HIDDEN_PROGRAM,
             theory_practice_balance=["pure_theory", "balanced", "applied_science"][number % 3])
    return site


ANSWERS = (
    {**STEM, "academic_level": "excellent", "learning_style": "practical", "budget_level": "medium"},
    {"stem_focus": "data_science", "class_size": "large", "teaching_format": ["self_paced"], PLAN: "yes_abroad"},
)


def snapshot_claims(token):
    assert token, "the full quiz response has no snapshot"
    return jwt.decode(token, security.SECRET_KEY, algorithms=[security.ALGORITHM])


def test_response_describes_the_shown_programs_and_counts_all(twelve_programs):
    body = submit_full_quiz(twelve_programs, *ANSWERS)

    assert set(body) == {"profile_id", "match_type", "matches", "comparison", "snapshot"}
    comparison = body["comparison"]
    assert set(comparison) == {"schema_version", "scoring_version", "total", "programs"}
    assert (comparison["schema_version"], comparison["scoring_version"]) == ("1", "full-quiz-3")
    assert comparison["total"] == 12
    assert len(body["matches"]) == 10

    shared = ("program_id", "program_name", "university_name", "field", "match_score")
    programs = compared(body)
    assert [[p[key] for key in shared] for p in programs] == [[m[key] for key in shared] for m in body["matches"]]
    assert [p["rank"] for p in programs] == list(range(1, 11))
    assert all(set(p) == PROGRAM_KEYS for p in programs)
    with SessionLocal() as db:
        for program in programs:
            stored = db.get(ProgramDB, program["program_id"])
            assert program["university_id"] == stored.university_id


def test_program_tuition_is_not_shown_in_the_results(site):
    _add(tuition_annual_eur=1000)
    [match] = submit_full_quiz(site)["matches"]
    assert match["tuition_annual"] is None


def test_admission_figures_and_ratings_are_left_out(twelve_programs):
    body = submit_full_quiz(twelve_programs, *ANSWERS)
    assert_nothing_hidden_is_shown(compared(body))
    assert_nothing_hidden_is_shown(snapshot_claims(body["snapshot"]))


def test_no_matches(site):
    _add()
    body = submit_full_quiz(site, {"fields_of_interest": ["other"]})
    assert body["matches"] == []
    assert body["comparison"] == {
        "schema_version": "1", "scoring_version": "full-quiz-3", "total": 0, "programs": []}
    assert snapshot_claims(body["snapshot"])["type"] == "results_snapshot"


def test_the_quick_quiz_response_does_not_change(site):
    _add()
    body = site.post("/api/submit/initial", json={"answers": _as_answers(STEM)}).json()
    assert set(body) == {"profile_id", "profile_token", "match_type", "matches"}


# --- The snapshot token ---


def _keys(value):
    if isinstance(value, dict):
        return set(value).union(*map(_keys, value.values()))
    return set().union(*map(_keys, value)) if isinstance(value, list) else set()


def test_snapshot_has_a_type_and_expires_after_a_day(site):
    _add()
    claims = snapshot_claims(submit_full_quiz(site)["snapshot"])
    assert claims["type"] == "results_snapshot"
    lifetime = datetime.fromtimestamp(claims["exp"], timezone.utc) - datetime.now(timezone.utc)
    assert timedelta(hours=23, minutes=59) < lifetime <= timedelta(hours=24)


def test_snapshot_holds_no_answers_and_nothing_about_the_student(twelve_programs):
    first, second = (submit_full_quiz(twelve_programs, *ANSWERS) for _ in range(2))
    assert first["profile_id"] != second["profile_id"]
    claims, same_answers = snapshot_claims(first["snapshot"]), snapshot_claims(second["snapshot"])

    # Whatever the claims are called, none differs between two students with the same answers.
    varying = {"exp", "iat", "jti"}
    assert {k: v for k, v in claims.items() if k not in varying} == {
        k: v for k, v in same_answers.items() if k not in varying}
    private = {"answers", "quiz_answers", "profile", "profile_id", "user_id", "account_id", "sub", "budget_max"}
    assert _keys(claims) & private == set()
    text = json.dumps(claims)
    questions_and_answers = [
        "fields_of_interest", "academic_level", "excellent", "budget_level", "stem_focus", "data_science",
        "class_size", "teaching_format", "self_paced", PLAN, "yes_abroad",
    ]
    assert [item for item in questions_and_answers if item in text] == []


def test_snapshot_is_not_an_access_or_quiz_profile_token(site):
    _add()
    snapshot = submit_full_quiz(site)["snapshot"]
    # Also when the claims name an existing account and profile.
    with SessionLocal() as db:
        account = StudentProfileDB(username="synthetic_owner", package_tier="decision_clarity")
        db.add(account)
        db.commit()
        account_id = account.id
    forged = {**snapshot_claims(snapshot), "user_id": account_id, "profile_id": 1}
    forged = jwt.encode(forged, security.SECRET_KEY, algorithm=security.ALGORITHM)
    for token in (snapshot, forged):
        assert site.get("/api/user/package-info", headers={"Authorization": f"Bearer {token}"}).status_code == 401
        assert site.get("/api/questions/extended", headers={HEADER: token}).status_code == 403

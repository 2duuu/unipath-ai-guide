"""
"Why this match" explanations in English and Romanian.

Contract (docs/decisions/0003-translated-match-explanations.md):
- The matching engines describe each explanation as reason codes with
  parameters. app.matching.explanations renders them in English or Romanian.
- The English rendering is exactly the text the engines produced before, so
  `reasoning` (stored, printed in the PDF and used by existing tests) is
  unchanged.
- Each serialized match carries `reasoning_translations` = {"en": ..., "ro": ...};
  "en" equals `reasoning`. Scores, ranking and match types do not change.
- Catalog names (programs, courses) are inserted verbatim, never used as format
  templates. Student preference values use the quiz's Romanian labels.
"""
import pytest

from app.domain.models import (
    CareerFocus,
    ExtendedUserProfile,
    FieldOfInterest,
    LocationPreference,
    University,
    UserProfile,
)

CEDILLA = set("şţŞŢ")


def explanations():
    # Imported per test so a missing module fails only the tests that need it.
    from app.matching import explanations as module
    return module


def school(match_type, *reasons):
    return explanations().Explanation("school", match_type, list(reasons))


def program(match_type, *reasons):
    return explanations().Explanation("program", match_type, list(reasons))


# --- English stays exactly as before ----------------------------------------

def test_school_explanation_matches_the_previous_english_text():
    text = school(
        "safety",
        ("strong_academic_match", {}),
        ("strong_programs", {"fields": ["engineering", "arts_humanities"]}),
        ("within_budget", {}),
        ("career_goals", {"career": "research_academia"}),
        ("location_preference", {"location": "europe_abroad"}),
    )
    assert isinstance(text, str)
    assert text == (
        "This is a safety school. strong academic match, strong programs in Engineering, Arts Humanities, "
        "within budget, aligns with research academia goals, matches europe abroad preference"
    )


def test_program_explanation_matches_the_previous_english_text():
    text = program(
        "reach",
        ("academic_stretch", {}),
        ("perfect_match_for", {"program": "Computer Science"}),
        ("high_interest_course", {"course": "Algorithms"}),
        ("learning_preferences", {}),
        ("geographic_mismatch", {}),
        ("over_budget_by", {"amount": 2500}),
    )
    assert text == (
        "This is a reach program. academic stretch, perfect match for Computer Science, "
        "you expressed high interest in Algorithms, matches your learning preferences, "
        "may not match your geographic preferences, €2,500 over budget"
    )


def test_explanation_without_reasons_matches_the_previous_english_text():
    assert school("target") == "This is a target school."
    assert program("target") == "This is a target program."


def test_course_interest_phrases_match_the_previous_english_text():
    assert program("target", ("high_interest_courses", {"count": 3})) == (
        "This is a target program. you expressed high interest in 3 courses"
    )
    assert program("target", ("moderate_interest_courses", {"count": 1})) == (
        "This is a target program. moderate interest in 1 course(s)"
    )
    assert program("target", ("some_interest", {})) == "This is a target program. some interest shown"


# --- Romanian ---------------------------------------------------------------

def test_romanian_school_explanation():
    text = school(
        "safety",
        ("strong_academic_match", {}),
        ("strong_programs", {"fields": ["engineering"]}),
        ("within_budget", {}),
    )
    assert text.render("ro") == (
        "Aceasta este o universitate sigură. Potrivire academică foarte bună, "
        "programe puternice în inginerie, în limita bugetului"
    )


def test_romanian_program_explanation_keeps_catalog_names():
    text = program(
        "reach",
        ("perfect_match_for", {"program": "Computer Science {0}"}),
        ("high_interest_course", {"course": "Algoritmi și structuri de date"}),
        ("over_budget_by", {"amount": 2500}),
    )
    assert text.render("ro") == (
        "Acesta este un program ambițios. Potrivire perfectă pentru Computer Science {0}, "
        "ai arătat un interes mare pentru Algoritmi și structuri de date, cu 2.500 € peste buget"
    )


@pytest.mark.parametrize(
    "match_type, expected",
    [
        ("safety", "Aceasta este o universitate sigură."),
        ("target", "Aceasta este o universitate țintă."),
        ("reach", "Aceasta este o universitate ambițioasă."),
    ],
)
def test_romanian_school_intro(match_type, expected):
    assert school(match_type).render("ro") == expected


def test_romanian_uses_quiz_labels_for_student_preferences():
    text = school(
        "target",
        ("career_goals", {"career": "public_sector"}),
        ("location_preference", {"location": "romania"}),
    )
    rendered = text.render("ro")
    assert "sectorul public" in rendered
    assert "România" in rendered


def test_romanian_course_counts_use_romanian_plurals():
    # The first phrase is capitalized (pinned by other tests), so compare in lower case.
    assert program("target", ("high_interest_courses", {"count": 3})).render("ro").lower().endswith(
        "ai arătat un interes mare pentru 3 cursuri"
    )
    assert program("target", ("high_interest_courses", {"count": 21})).render("ro").lower().endswith(
        "ai arătat un interes mare pentru 21 de cursuri"
    )
    assert program("target", ("moderate_interest_courses", {"count": 1})).render("ro").lower().endswith(
        "interes moderat pentru 1 curs"
    )


def test_every_reason_renders_in_both_languages():
    module = explanations()
    for kind in ("school", "program"):
        for code, params in module.SAMPLE_PARAMS.items():
            text = module.Explanation(kind, "target", [(code, params)])
            en, ro = text.render("en"), text.render("ro")
            assert en and ro, code
            assert en != ro, code
            assert not (CEDILLA & set(ro)), code


def test_unknown_reason_code_is_rejected():
    with pytest.raises(ValueError):
        school("target", ("made_up_reason", {}))


def test_unknown_language_falls_back_to_english():
    text = school("target", ("within_budget", {}))
    assert text.render("de") == str(text)


def test_translations_cover_every_supported_language():
    text = school("target", ("within_budget", {}))
    assert text.translations() == {"en": str(text), "ro": text.render("ro")}


# --- Engines ----------------------------------------------------------------

def sample_university(**overrides):
    data = dict(
        name="Example Technical University",
        location="Cluj-Napoca, Romania",
        location_type=LocationPreference.ROMANIA,
        acceptance_rate=0.5,
        avg_gpa=3.5,
        tuition_annual=2000,
        strong_programs=[FieldOfInterest.ENGINEERING],
        size="large",
        description="Synthetic test university",
        application_requirements=[],
        deadlines={},
    )
    data.update(overrides)
    return University(**data)


def sample_profile():
    profile = UserProfile()
    profile.fields_of_interest = [FieldOfInterest.ENGINEERING]
    profile.career_focus = CareerFocus.INDUSTRY
    profile.location_preference = LocationPreference.ROMANIA
    profile.gpa = 3.6
    profile.budget_max = 5000
    return profile


def test_university_engine_returns_a_translatable_explanation():
    from app.matching.engine import MatchingEngine

    _, _, reasoning = MatchingEngine().calculate_match_score(sample_profile(), sample_university())
    assert isinstance(reasoning, explanations().Explanation)
    assert reasoning.startswith("This is a ")
    assert reasoning.render("ro").startswith("Aceasta este o universitate ")
    assert "inginerie" in reasoning.render("ro")


def test_explanations_do_not_change_scores_match_types_or_english_text():
    """Characterization: values recorded from the engine before this change."""
    from app.matching.engine import MatchingEngine

    score, match_type, reasoning = MatchingEngine().calculate_match_score(sample_profile(), sample_university())
    assert score == 80.0
    assert match_type == "target"
    assert reasoning == (
        "This is a target school. good academic fit, strong programs in Engineering, over budget, "
        "aligns with industry goals, matches romania preference"
    )
    assert reasoning.render("ro") == (
        "Aceasta este o universitate țintă. Potrivire academică bună, programe puternice în inginerie, "
        "peste buget, se potrivește cu obiectivul tău (industrie), "
        "corespunde preferinței tale de locație (România)"
    )


def test_program_engine_returns_a_translatable_explanation(monkeypatch):
    from app.db.database import ProgramDB, UniversityDB
    from app.matching.refined_engine import RefinedMatchingEngine

    class Course:
        def __init__(self, course_id, name):
            self.id = course_id
            self.name = name

    engine = RefinedMatchingEngine()
    monkeypatch.setattr(engine.db_query, "get_courses_by_program_id", lambda _id: [Course(1, "Circuite {x}")])
    program_record = ProgramDB(
        id=10, name="Electronică Aplicată", field="engineering", degree_level="bachelor",
        language="romanian", duration_years=4, tuition_annual_eur=9000, university_id=1,
    )
    university_record = UniversityDB(id=1, name="Example Technical University", city="Cluj-Napoca", country="Romania")
    extended = ExtendedUserProfile(primary_field=FieldOfInterest.ENGINEERING)
    extended.course_preferences = {1: "high"}

    _, match_type, reasoning = engine.calculate_program_score(sample_profile(), extended, program_record, university_record)
    assert isinstance(reasoning, explanations().Explanation)
    assert match_type in ("safety", "target", "reach")
    ro = reasoning.render("ro")
    assert ro.startswith("Acesta este un program ")
    assert "ai arătat un interes mare pentru Circuite {x}" in ro
    assert "peste buget" in ro


# --- Serialized results -----------------------------------------------------

def test_serialized_university_match_has_translations():
    from app.api.serializers import serialize_university_match
    from app.domain.models import UniversityMatch

    reasoning = school("target", ("within_budget", {}))
    match = UniversityMatch(
        university=sample_university(), match_score=70.0, match_type="target",
        reasoning=str(reasoning), reasoning_translations=reasoning.translations(),
    )
    data = serialize_university_match(match)
    assert data["reasoning"] == "This is a target school. within budget"
    assert data["reasoning_translations"]["en"] == data["reasoning"]
    assert data["reasoning_translations"]["ro"] == "Aceasta este o universitate țintă. În limita bugetului"


def test_serialized_match_without_translations_still_has_the_field():
    """Matches built without translations (older code paths) serialize to {}."""
    from app.api.serializers import serialize_university_match
    from app.domain.models import UniversityMatch

    match = UniversityMatch(university=sample_university(), match_score=70.0, match_type="target", reasoning="x")
    assert serialize_university_match(match)["reasoning_translations"] == {}

"""
Program-specific GPA and tuition in program matching.

The refined engine scores, classifies and filters programs using each program's
own average GPA (avg_gpa, 0-4 scale) and tuition (tuition_annual_eur), falling
back to the university's tuition only when a program has none. Missing GPA is
treated as unknown (neutral), never as a perfect or zero match.

All data here is synthetic and created per test; nothing reads the real catalog.
(Rewritten from the earlier BAC-score tests after avg_bac_score/min_bac_score and
tuition_annual_usd were removed from the schema; agreed with the project owner.)
"""
import pytest

from app.db.database import ProgramDB, SessionLocal, UniversityDB
from app.domain.models import ExtendedUserProfile, FieldOfInterest, UserProfile
from app.matching.refined_engine import RefinedMatchingEngine

BUDGET = 2000
STUDENT_GPA = 3.5


@pytest.fixture
def catalog(test_db):
    """Two synthetic universities with programs that differ in GPA and tuition."""
    db = SessionLocal()
    try:
        tech = UniversityDB(
            name="Synthetic Tech University", city="Cluj-Napoca", country="Romania",
            type="public", acceptance_rate=0.5, tuition_eu=3000, tuition_annual_eur=3000,
            languages_offered=["Romanian", "English"],
        )
        cheap = UniversityDB(
            name="Synthetic Applied University", city="Iasi", country="Romania",
            type="public", acceptance_rate=0.5, tuition_eu=1200, tuition_annual_eur=1200,
            languages_offered=["Romanian", "English"],
        )
        db.add_all([tech, cheap])
        db.flush()

        def program(uni, name, avg_gpa, tuition, degree="bachelor"):
            return ProgramDB(
                university_id=uni.id, name=name, field="stem", degree_level=degree,
                duration_years=3, language="English", strength_rating=8.0,
                avg_gpa=avg_gpa, tuition_annual_eur=tuition,
            )

        programs = {
            "accessible": program(tech, "Synthetic Informatics", 3.0, 1000),
            "selective": program(tech, "Synthetic Data Science", 3.9, 1800),
            # No program GPA or tuition: GPA is unknown, tuition falls back to the university (3000).
            "unknown": program(tech, "Synthetic Robotics", None, None),
            # Expensive program at a cheap university: the program's own tuition must win.
            "expensive": program(cheap, "Synthetic Software Engineering", 3.5, 4000),
            "master": program(tech, "Synthetic AI Master", 3.0, 1000, degree="master"),
        }
        db.add_all(programs.values())
        db.commit()
        ids = {key: p.id for key, p in programs.items()}
        uni_ids = {"tech": tech.id, "cheap": cheap.id}
    finally:
        db.close()

    db = SessionLocal()
    try:
        yield {
            "programs": {k: db.get(ProgramDB, v) for k, v in ids.items()},
            "universities": {k: db.get(UniversityDB, v) for k, v in uni_ids.items()},
        }
    finally:
        db.close()


@pytest.fixture
def profile():
    return UserProfile(
        name="Synthetic Student",
        gpa=STUDENT_GPA,
        fields_of_interest=[FieldOfInterest.STEM],
        budget_max=BUDGET,
        preferences={"program_duration": "bachelor", "language_preference": "english_only"},
    )


@pytest.fixture
def extended():
    return ExtendedUserProfile(
        primary_field=FieldOfInterest.STEM,
        specialization="software_computer",
        course_preferences={},
        teaching_preferences=["project_based"],
    )


@pytest.fixture
def engine():
    matcher = RefinedMatchingEngine()
    yield matcher
    matcher.close()


# --- Academic fit and match type use the program's own GPA ------------------

def test_academic_fit_uses_program_gpa(engine, profile, catalog):
    programs = catalog["programs"]
    accessible = engine._score_academic_fit(profile, programs["accessible"])
    selective = engine._score_academic_fit(profile, programs["selective"])
    assert accessible == 1.0  # student 0.5 above the program average
    assert selective == 0.5  # student 0.4 below the program average
    assert accessible > selective


def test_missing_program_gpa_is_neutral_not_perfect_or_zero(engine, profile, catalog):
    assert engine._score_academic_fit(profile, catalog["programs"]["unknown"]) == 0.5


def test_match_type_uses_program_gpa(engine, profile, catalog):
    programs, tech = catalog["programs"], catalog["universities"]["tech"]
    assert engine._determine_program_match_type(profile, programs["accessible"], tech) == "safety"
    assert engine._determine_program_match_type(profile, programs["selective"], tech) == "reach"
    assert engine._determine_program_match_type(profile, programs["unknown"], tech) == "target"


def test_programs_at_the_same_university_score_differently(engine, profile, extended, catalog):
    programs, tech = catalog["programs"], catalog["universities"]["tech"]
    accessible, _, _ = engine.calculate_program_score(profile, extended, programs["accessible"], tech)
    selective, _, _ = engine.calculate_program_score(profile, extended, programs["selective"], tech)
    assert accessible > selective


# --- Budget uses the program's own tuition ----------------------------------

def test_budget_reasoning_uses_program_tuition(engine, profile, extended, catalog):
    programs, universities = catalog["programs"], catalog["universities"]
    # Within budget although the university's tuition (3000) is over it.
    _, _, within = engine.calculate_program_score(profile, extended, programs["accessible"], universities["tech"])
    assert "within budget" in within
    # Over budget although the university's tuition (1200) is within it.
    _, _, over = engine.calculate_program_score(profile, extended, programs["expensive"], universities["cheap"])
    assert "€2,000 over budget" in over


def test_find_program_matches_filters_by_program_tuition(engine, profile, extended, catalog):
    matches = engine.find_program_matches(profile, extended, limit=10)
    names = {m.program_name for m in matches}
    assert names == {"Synthetic Informatics", "Synthetic Data Science"}
    tuition = {m.program_name: m.tuition_annual for m in matches}
    assert tuition == {"Synthetic Informatics": 1000, "Synthetic Data Science": 1800}


def test_program_without_tuition_falls_back_to_university_tuition(engine, profile, extended, catalog):
    profile.budget_max = 3000
    matches = {m.program_name: m for m in engine.find_program_matches(profile, extended, limit=10)}
    assert matches["Synthetic Robotics"].tuition_annual == 3000
    assert "Synthetic Software Engineering" not in matches  # 4000, over the budget


# --- Result shape -------------------------------------------------------------

def test_matches_are_sorted_and_respect_degree_level(engine, profile, extended, catalog):
    matches = engine.find_program_matches(profile, extended, limit=10)
    scores = [m.match_score for m in matches]
    assert scores == sorted(scores, reverse=True)
    assert all(m.degree_level == "bachelor" for m in matches)
    assert all(m.match_type in ("safety", "target", "reach") for m in matches)
    assert matches[0].program_name == "Synthetic Informatics"


def test_balanced_recommendations_come_from_the_eligible_programs(engine, profile, extended, catalog):
    matches = engine.get_balanced_program_recommendations(profile, extended)
    assert matches
    assert {m.program_name for m in matches} <= {"Synthetic Informatics", "Synthetic Data Science"}

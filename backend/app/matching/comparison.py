"""What the program comparison and its exports say about one matched program.

Turns the points of the full quiz engine into components, strong and weak points, and catalog
facts with their verification status. It never changes a score.
Contract: docs/contracts.md; decision: docs/decisions/0013-program-comparison.md
"""
from typing import Any, Dict, List, Mapping, Optional, Sequence
from urllib.parse import urlsplit

from app.db.database import CourseDB, ProgramDB, UniversityDB
from app.domain.models import ExtendedUserProfile, UserProfile

SCHEMA_VERSION = "1"
# Changes whenever the weights or rules of docs/decisions/0011 change.
SCORING_VERSION = "full-quiz-3"

MAX_POINTS = {
    "field": 25, "academic": 18, "courses": 16, "study_preferences": 15, "budget": 6,
    "learning_style": 6, "interdisciplinary": 5, "international": 5, "location": 4,
}

NOT_VERIFIED, UNKNOWN = "not_verified", "unknown"


def _value(item: Any) -> Any:
    return getattr(item, "value", item)


def _component(name: str, points: float, status: str = "scored", note: Optional[str] = None) -> Dict[str, Any]:
    return {"id": name, "points": points, "max_points": MAX_POINTS[name], "status": status, "note": note}


def _status_and_note(
    name: str,
    profile: UserProfile,
    extended: ExtendedUserProfile,
    program: ProgramDB,
    university: UniversityDB,
    courses: Sequence[CourseDB],
    chosen_fields: set,
) -> tuple:
    """Whether a component compared a real answer with real data, and what to be careful about."""
    unanswered, no_data = ("neutral", "no_answer"), ("neutral", "no_data")
    if name == "field" and not chosen_fields and not extended.specialization:
        return unanswered
    if name == "academic":
        if not profile.gpa:
            return "not_scored", "no_answer"
        return ("scored", "unverified_figure") if program.avg_gpa else no_data
    if name == "courses":
        if not courses:
            return no_data
        if not any(course.id in extended.course_preferences for course in courses):
            return unanswered
    if name == "study_preferences":
        answered = (
            extended.career_focus
            or extended.class_size_preference not in (None, "", "no_preference")
            or extended.theory_practice_balance
            or (extended.teaching_preferences and program.teaching_format)
        )
        return ("scored", "partly_estimated") if answered else unanswered
    if name == "budget":
        # Every tuition is unverified (decision 0013).
        return ("scored", "unverified_figure") if profile.budget_max else ("not_scored", "no_budget_limit")
    if name == "learning_style":
        if not extended.learning_style:
            return unanswered
        if not program.theory_practice_balance:
            return no_data
    if name == "interdisciplinary":
        if not extended.interdisciplinary or "no_interdisciplinary" in extended.interdisciplinary:
            return unanswered
    if name == "international":
        if not program.international_opportunities:
            return no_data
        if extended.geographic_focus in (None, "", "maybe", "undecided"):
            return unanswered
    if name == "location" and _value(profile.location_preference) != "no_preference":
        if not profile.location_preference:
            return unanswered
        if not university.country:
            return no_data
    return "scored", None


def _strong_and_weak_points(
    components: Sequence[Dict[str, Any]],
    profile: UserProfile,
    extended: ExtendedUserProfile,
    program: ProgramDB,
    courses: Sequence[CourseDB],
    chosen_fields: set,
) -> tuple:
    strengths: List[Dict[str, Any]] = []
    weaknesses: List[Dict[str, Any]] = []

    def add(items: List[Dict[str, Any]], code: str, **params: Any) -> None:
        items.append({"code": code, "params": params})

    # Only a real answer compared with real data can be a strong or weak point.
    share = {c["id"]: c["points"] / c["max_points"] for c in components if c["status"] == "scored"}

    if "field" in share and program.field in chosen_fields:
        add(strengths, "field_interest", field=program.field)
    if "courses" in share:
        ratings = [extended.course_preferences.get(course.id) for course in courses]
        if "high" in ratings:
            add(strengths, "course_interest", count=ratings.count("high"))
        elif "medium" not in ratings:
            add(weaknesses, "course_low_interest")
    if share.get("study_preferences", 0) > 0.7:
        add(strengths, "study_preferences")
    if share.get("learning_style") == 1:
        add(strengths, "study_style", style=extended.learning_style)
    elif share.get("learning_style") == 0:
        add(weaknesses, "study_style_mismatch")
    if "interdisciplinary" in share:
        if share["interdisciplinary"] > 0.8:
            add(strengths, "interdisciplinary")
        elif share["interdisciplinary"] <= 0.2:
            add(weaknesses, "interdisciplinary_mismatch")
    if "international" in share:
        if share["international"] > 0.8:
            add(strengths, "international")
        elif share["international"] < 0.4:
            add(weaknesses, "international_mismatch")
    location = _value(profile.location_preference)
    if share.get("location") == 1 and location != "no_preference":
        add(strengths, "location", location=location)
    elif share.get("location") == 0:
        add(weaknesses, "location_mismatch")
    return strengths, weaknesses


def catalog_fact(value: Any = None) -> Dict[str, Any]:
    """A catalog value without a recorded source. Blank, zero and missing are all unknown."""
    if isinstance(value, str):
        value = value.strip()
    value = value or None
    return {
        "value": value,
        "status": UNKNOWN if value is None else NOT_VERIFIED,
        "source_url": None,
        "retrieved_at": None,
        "academic_year": None,
    }


def ownership_fact(stored: Optional[str]) -> Dict[str, Any]:
    ownership = (stored or "").strip().lower()
    return catalog_fact(ownership if ownership in ("public", "private") else None)


def describe_university(university: UniversityDB) -> Dict[str, Any]:
    """A university's facts for a comparison. It has no score, rank or acceptance rate."""
    return {
        "facts": {
            "city": catalog_fact(university.city),
            "ownership": ownership_fact(university.type),
            "student_count": catalog_fact(university.student_count),
            "founded_year": catalog_fact(university.founded_year),
            # Nearly every record holds the same value, so it is a placeholder (decision 0014).
            "teaching_languages": catalog_fact(),
            "tuition_annual_eur": catalog_fact(),
        },
        "official_url": web_address(university.website),
    }


def _facts(program: ProgramDB, university: UniversityDB) -> Dict[str, Any]:
    return {
        "city": catalog_fact(university.city),
        "degree_level": catalog_fact((program.degree_level or "").lower()),
        "duration_years": catalog_fact(program.duration_years),
        "teaching_language": catalog_fact(program.language),
        # Time-sensitive, and the catalog records no source or academic year (decision 0013).
        "tuition_annual_eur": catalog_fact(),
        # The catalog has no such fields.
        "accommodation_monthly_eur": catalog_fact(),
        "faculty": catalog_fact(),
        "ownership": ownership_fact(university.type),
        "university_type": catalog_fact(),
        "theory_practice_balance": catalog_fact(program.theory_practice_balance),
    }


def web_address(url: Optional[str]) -> Optional[str]:
    try:
        parts = urlsplit((url or "").strip())
    except ValueError:
        return None
    return parts.geturl() if parts.scheme in ("http", "https") and parts.netloc else None


def describe_program(
    points: Mapping[str, float],
    profile: UserProfile,
    extended: ExtendedUserProfile,
    program: ProgramDB,
    university: UniversityDB,
    courses: Sequence[CourseDB],
    chosen_fields: set,
) -> Dict[str, Any]:
    """A ComparisonProgram without its rank and score, which depend on all the results."""
    components = [
        _component(name, points[name], *_status_and_note(
            name, profile, extended, program, university, courses, chosen_fields))
        for name in MAX_POINTS
    ]
    strengths, weaknesses = _strong_and_weak_points(
        components, profile, extended, program, courses, chosen_fields)
    return {
        "program_id": program.id,
        "program_name": program.name,
        "university_id": university.id,
        "university_name": university.name,
        "field": program.field,
        "components": components,
        "strengths": strengths,
        "weaknesses": weaknesses,
        "facts": _facts(program, university),
        "official_url": web_address(university.website),
    }

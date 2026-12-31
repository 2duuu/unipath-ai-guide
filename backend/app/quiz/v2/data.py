"""What is known about each program: the catalog, checked, and optionally invented sample values.

Contract: docs/decisions/0017-quiz-v2-questions-and-scoring.md, "Program data".
"""
import json
import logging
import re
from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from functools import lru_cache
from pathlib import Path
from typing import Any, Callable, Dict, FrozenSet, List, Optional, Tuple, Union

from sqlalchemy.orm import Session

from app.core.sample_data import sample_is_on
from app.db.database import BASE_DIR, CourseDB, ProgramDB, ProgramDetailDB, UniversityDB
from app.matching.comparison import web_address
from app.quiz.v2.questions import (
    AFTER_FIELD, BEFORE_FIELD, FIELD_QUESTIONS, FIELDS, GRADE_RANGES, LEVELS, NOT_SURE, QUICK, SPECIALIZATIONS,
    Definition,
)

logger = logging.getLogger(__name__)

REAL = ("official", "editorial")
# The catalog spells some cities in two ways.
CITY_NAMES = {"Bucuresti": "Bucharest"}
SAMPLE_SETTING = "QUIZ_SAMPLE_DATA"
SAMPLE_PATH = BASE_DIR / "data" / "sample_program_details.json"

DEGREES = {"bachelor": "bachelor", "master": "master", "phd": "doctorate", "doctorate": "doctorate"}
LANGUAGE_CODES = {
    "english": "en", "romanian": "ro", "german": "de", "french": "fr", "hungarian": "hu", "spanish": "es",
    "italian": "it", "dutch": "nl",
}
COUNTRY_CODES = {
    "austria": "AT", "belgium": "BE", "bulgaria": "BG", "croatia": "HR", "cyprus": "CY", "czechia": "CZ",
    "czech republic": "CZ", "denmark": "DK", "estonia": "EE", "finland": "FI", "france": "FR", "germany": "DE",
    "greece": "GR", "hungary": "HU", "ireland": "IE", "italy": "IT", "latvia": "LV", "lithuania": "LT",
    "luxembourg": "LU", "malta": "MT", "netherlands": "NL", "poland": "PL", "portugal": "PT", "romania": "RO",
    "slovakia": "SK", "slovenia": "SI", "spain": "ES", "sweden": "SE", "iceland": "IS", "liechtenstein": "LI",
    "norway": "NO", "switzerland": "CH", "united kingdom": "GB",
}


# --- The form of each value ---


def _is_flag(value: Any) -> bool:
    return isinstance(value, bool)


def _is_amount(value: Any) -> bool:
    return type(value) in (int, float) and 0 <= value < float("inf")


def _is_population(value: Any) -> bool:
    return type(value) is int and value > 0


def _is_tuition(value: Any) -> bool:
    return (isinstance(value, dict) and set(value) <= {"eu_eea", "swiss", "other"}
            and all(map(_is_amount, value.values())))


def _is_text(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _is_address(value: Any) -> bool:
    return isinstance(value, str) and web_address(value) is not None


def _is_language_name(value: Any) -> bool:
    return isinstance(value, str) and value.lower() in LANGUAGE_CODES


def is_day(value: Any) -> bool:
    """A real date, only as YYYY-MM-DD."""
    if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return False
    try:
        date.fromisoformat(value)
    except ValueError:
        return False
    return True


def _is_month_day(value: Any) -> bool:
    return isinstance(value, str) and is_day(f"2028-{value}")  # a leap year, so that 02-29 is a day


def _has(value: Any, required: Dict[str, Callable[[Any], bool]], optional: Dict[str, Callable[[Any], bool]]) -> bool:
    """An object with the required keys, no unknown ones, and right values."""
    checks = {**required, **optional}
    return (isinstance(value, dict) and set(required) <= set(value) <= set(checks)
            and all(checks[key](item) for key, item in value.items()))


def _is_deadline(value: Any) -> bool:
    is_date, day = (_is_month_day, "month_day") if isinstance(value, dict) and "month_day" in value else (is_day, "date")
    return _has(value, {
        "start": _one_of(("september", "february")), "who": _one_of(("eu_eea", "other", "everyone")),
        "round": _one_of(("early", "regular")), day: is_date,
    }, {"opens": is_date, "if": _one_of(("housing",))})


def _is_deadlines(value: Any) -> bool:
    return isinstance(value, list) and 1 <= len(value) <= 6 and all(map(_is_deadline, value))


def _is_length(value: Any) -> bool:
    return type(value) is int and 1 <= value <= 14


def _is_semester_fee(value: Any) -> bool:
    return _has(value, {"amount": _is_amount}, {"includes_ticket": _is_flag})


def _is_places(value: Any) -> bool:
    return _has(value, {}, {"count": _is_population, "selection": _is_flag})


def _is_bac_profiles(value: Any) -> bool:
    return _has(value, {"accepted": lambda item: bool(item) and _list_of(("real", "uman"))(item)}, {"theoretical_only": _is_flag})


def _is_extra_language(value: Any) -> bool:
    return _has(value, {"language": _one_of(set(LANGUAGE_CODES.values()))}, {"level": _one_of(("A1", "A2", *LEVELS[:-1]))})


def _is_published_level(value: Any) -> bool:
    return isinstance(value, dict) and all(level in GRADE_RANGES.get(diploma, ()) for diploma, level in value.items())


def _options(definition: Definition) -> set:
    return set(definition.options) - {NOT_SURE, *definition.exclusive}


def _one_of(options) -> Callable[[Any], bool]:
    return lambda value: isinstance(value, str) and value in options


def _list_of(options) -> Callable[[Any], bool]:
    return lambda value: isinstance(value, list) and all(isinstance(item, str) and item in options for item in value)


VALID: Dict[str, Callable[[Any], bool]] = {
    "quiz_field": _one_of(FIELDS),
    "specializations": _list_of({option for areas in SPECIALIZATIONS.values() for option in _options(areas)}),
    "activities": _list_of(_options(QUICK["activities"])),
    "career_goals": _list_of(_options(QUICK["career_goal"])),
    "combines": _list_of(_options(AFTER_FIELD["combine_fields"])),
    "industries": _list_of(_options(FIELD_QUESTIONS["industries"])),
    "work_types": _list_of(_options(FIELD_QUESTIONS["work_type"])),
    "environments": _list_of(_options(FIELD_QUESTIONS["environment"])),
    "markets": _list_of(_options(FIELD_QUESTIONS["market"])),
    "work_settings": _list_of(_options(FIELD_QUESTIONS["work_setting"])),
    "analytical_creative": _one_of(_options(FIELD_QUESTIONS["analytical_creative"])),
    "patient_contact": _one_of(_options(FIELD_QUESTIONS["patient_contact"])),
    "subjects": _list_of(_options(QUICK["subjects"])),
    "theory_practice": _one_of(_options(FIELD_QUESTIONS["theory_practice"])),
    "teaching_formats": _list_of(_options(BEFORE_FIELD["teaching_formats"])),
    "class_size": _one_of(_options(BEFORE_FIELD["class_size"])),
    "international_placements": _is_flag,
    "entrance_exam": _is_flag,
    "state_funded": _is_flag,
    "scholarship": _is_flag,
    "dorm": _is_flag,
    "tuition_eur": _is_tuition,
    "living_costs_eur": _is_amount,
    "city_population": _is_population,
    "language_level": _one_of(LEVELS[:-1]),  # a program never requires a native speaker
    "published_level": _is_published_level,
    # From here on: docs/decisions/0037-real-programs-in-the-catalog.md
    "teaching_language": _is_language_name,
    "program_page": _is_address,
    "city": _is_text,
    "application_deadlines": _is_deadlines,
    "length_semesters": _is_length,
    "semester_fee_eur": _is_semester_fee,
    "places": _is_places,
    "bac_profiles": _is_bac_profiles,
    "extra_language": _is_extra_language,
}


def is_valid(name: str, value: Any) -> bool:
    """Whether `value` has the form of the detail `name`."""
    check = VALID.get(name)
    return check is not None and check(value)


# --- Sample values ---


def sample_details() -> Dict[Tuple[int, str], Any]:
    """Invented values for trying the quiz, or nothing if they are off. RuntimeError if misused."""
    if not sample_is_on(SAMPLE_SETTING):
        return {}
    try:
        return _read_sample(SAMPLE_PATH)
    except (OSError, ValueError, KeyError, TypeError) as error:
        raise RuntimeError(f"{SAMPLE_SETTING} is on, but {SAMPLE_PATH} could not be read: {error}") from error


@lru_cache(maxsize=1)
def _read_sample(path: Path) -> Dict[Tuple[int, str], Any]:
    rows = json.loads(path.read_text(encoding="utf-8"))
    return {(row["program_id"], row["name"]): row["value"] for row in rows}


# --- Programs ---


@dataclass(frozen=True)
class Source:
    """Where a stored value comes from."""
    basis: str
    url: Optional[str]
    retrieved_at: Optional[str]
    academic_year: Optional[str]


@dataclass(frozen=True)
class ProgramData:
    """A program with its known values. `details` has no entry for an unknown one."""
    id: int
    name: str
    university_id: int
    university_name: str
    stored_city: Optional[str]  # for display; `city` is for comparing
    country_name: Optional[str]
    degree_level: Optional[str]
    duration_years: Union[int, float, None]  # 3.5 for 7 semesters
    language: Optional[str]  # as stored
    details: Dict[str, Any]
    courses: Tuple[Tuple[int, str], ...]  # ID and name
    # Of the details from program_details
    sources: Dict[str, Source]
    invented: FrozenSet[str]  # the names of details with a sample value
    ownership: Optional[str]  # as stored
    website: Optional[str]

    @property
    def has_sample(self) -> bool:
        return bool(self.invented)

    @property
    def city(self) -> Optional[str]:
        return CITY_NAMES.get(self.stored_city, self.stored_city)

    @property
    def degree(self) -> Optional[str]:
        return DEGREES.get((self.degree_level or "").strip().lower())

    @property
    def country(self) -> Optional[str]:
        return COUNTRY_CODES.get((self.country_name or "").strip().lower())

    @property
    def languages(self) -> List[Optional[str]]:
        """Codes of the teaching languages, None for one that is unknown."""
        return [LANGUAGE_CODES.get(name.strip().lower()) for name in (self.language or "").split(",")]


@dataclass(frozen=True)
class Catalog:
    programs: List[ProgramData]
    without_programs: int  # universities that cannot be compared

    @property
    def cities(self) -> List[str]:
        return sorted({program.city for program in self.programs if program.city})

    @property
    def course_ids(self) -> set:
        return {id for program in self.programs for id, _ in program.courses}


def load_deadlines(db: Session) -> Dict[int, Any]:
    """The known deadlines of each program, by its ID."""
    rows = db.query(ProgramDetailDB).filter(
        ProgramDetailDB.name == "application_deadlines", ProgramDetailDB.basis.in_(REAL))
    return {row.program_id: row.value for row in rows if _is_valid(row.program_id, row.name, row.value)}


def load_catalog(db: Session) -> Catalog:
    courses, details, sources = defaultdict(list), defaultdict(dict), defaultdict(dict)
    for id, program_id, name in db.query(CourseDB.id, CourseDB.program_id, CourseDB.name).order_by(CourseDB.id):
        courses[program_id].append((id, name))
    # Sample values never count as real ones, even if they get into the catalog.
    for row in db.query(ProgramDetailDB).filter(ProgramDetailDB.basis.in_(REAL)):
        details[row.program_id][row.name] = row.value
        sources[row.program_id][row.name] = Source(row.basis, row.source_url, row.retrieved_at, row.academic_year)
    samples = defaultdict(dict)
    for (program_id, name), value in sample_details().items():
        samples[program_id][name] = value

    universities = {university.id: university for university in db.query(UniversityDB)}
    programs = [
        _program(program, universities[program.university_id], details[program.id], samples[program.id],
                 tuple(courses[program.id]), sources[program.id])
        for program in db.query(ProgramDB).order_by(ProgramDB.id) if program.university_id in universities
    ]
    with_programs = {program.university_id for program in programs}
    return Catalog(programs, len(universities) - len(with_programs))


def _program(
    program: ProgramDB, university: UniversityDB, stored: dict, sample: dict, courses: tuple, sources: dict,
) -> ProgramData:
    if program.theory_practice_balance is not None:
        stored = {"theory_practice": program.theory_practice_balance, **stored}
    # A sample value never replaces a stored one, even if the stored one turns out to be invalid.
    known = {name: value for name, value in stored.items() if _is_valid(program.id, name, value)}
    invented = {name: value for name, value in sample.items()
                if name not in stored and _is_valid(program.id, name, value)}
    semesters = known.get("length_semesters")
    years = program.duration_years if semesters is None else semesters / 2 if semesters % 2 else semesters // 2
    return ProgramData(
        id=program.id, name=program.name, university_id=university.id, university_name=university.name,
        stored_city=known.get("city", university.city), country_name=university.country, degree_level=program.degree_level,
        duration_years=years, language=program.language, details={**known, **invented},
        courses=courses, sources=sources, invented=frozenset(invented), ownership=university.type,
        website=known.get("program_page", university.website),
    )


def _is_valid(program_id: int, name: str, value: Any) -> bool:
    if is_valid(name, value):
        return True
    logger.warning("Program %s: the value of %s is invalid and counts as unknown", program_id, name)
    return False

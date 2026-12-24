"""Version 2's questions: IDs, options, limits and order. The texts are in texts.py.

Contract: docs/decisions/0017-quiz-v2-questions-and-scoring.md. An ID never changes its meaning,
because stored answers and program data use it.
"""
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Sequence, Tuple

from app.quiz.v2.texts import COURSE_TEXT, NOT_SURE_TEXT, RANGE_LABELS, TEXTS

NOT_SURE = "not_sure"
COURSE_PREFIX = "course_interest_"
COURSE_RATINGS = ("high", "medium", "low", "none")
MAX_TEXT_LENGTH = 200


@dataclass(frozen=True)
class Definition:
    type: str
    options: Tuple[str, ...] = ()
    max_selections: Optional[int] = None
    exclusive: Tuple[str, ...] = ()


def _choice(options: str) -> Definition:
    return Definition("choice", (*options.split(), NOT_SURE))


def _several(options: str, maximum: Optional[int] = None, exclusive: str = "") -> Definition:
    alone = tuple(exclusive.split())
    return Definition("multiple_choice", (*options.split(), *alone, NOT_SURE), maximum, (*alone, NOT_SURE))


FIELDS = tuple(
    "computing_it natural_sciences_math engineering architecture_construction agriculture_veterinary "
    "health_medicine business_economics social_sciences law education humanities_languages arts_design "
    "other".split())
LANGUAGES = ("en", "ro", "de", "fr", "hu", "es", "it", "nl")
LEVELS = ("B1", "B2", "C1", "C2", "native")  # from lowest to highest
GRADE_RANGES: Dict[str, Tuple[str, ...]] = {  # from best to lowest
    "ro_bac": ("9.5_10", "9_9.49", "8_8.99", "7_7.99", "6_6.99"),
    "de_abitur": ("1.0_1.4", "1.5_1.9", "2.0_2.4", "2.5_2.9", "3.0_4.0"),
    "ib": ("40_45", "35_39", "30_34", "24_29"),
    "uk_a_levels": ("a_star_aa_up", "aaa_aab", "abb_bbb", "bbc_ccc", "below_ccc"),
    "other": (),
}

QUICK: Dict[str, Definition] = {
    "degree": _choice("bachelor master doctorate"),
    "fields": Definition("fields", FIELDS, 3),
    "subjects": _several(
        "mathematics physics chemistry biology computer_science native_language foreign_languages history "
        "geography economics philosophy_social art music sport technology", 3),
    "activities": _several(
        "building_repairing solving_problems experimenting working_with_data helping_caring teaching_explaining "
        "persuading_leading organising_planning writing designing_creating outdoors_nature", 3),
    "career_goal": _choice("research_academia industry entrepreneurship public_sector"),
    "study_preference": _choice("mostly_theory mix applied_projects laboratory"),
    "grades": Definition("grades", tuple(GRADE_RANGES)),
    "budget": _choice("up_to_5000 up_to_10000 up_to_15000 up_to_25000 no_limit"),
    "countries": _several(
        "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO CH GB",
        exclusive="anywhere"),
    "languages": Definition("languages", LANGUAGES, 5),
    "priorities": _several("interests study_style career cost location", 2),
}

# The questions for the main field come after `study_abroad_work`.
BEFORE_FIELD: Dict[str, Definition] = {
    "teaching_formats": _several(
        "traditional_lectures interactive_seminars project_based self_paced case_studies laboratory", 2),
    "class_size": _choice("small medium large"),
    "study_abroad_work": _choice("yes_abroad maybe no_home"),
}
AFTER_FIELD: Dict[str, Definition] = {
    "combine_fields": _several("with_business with_technology with_sciences with_humanities_social", 2, "no"),
    "place": Definition("place", ("big_city", "medium_city", "small_town", "cities", "no_preference")),
    "support": _several("state_funded scholarship dorm", exclusive="none"),
    "deal_breakers": _several("over_budget other_country entrance_exam no_dorm", exclusive="none"),
    "citizenship": _choice("eu_eea swiss other"),
}

SPECIALIZATIONS: Dict[str, Definition] = {field: _choice(options) for field, options in {
    "computing_it": "software ai_data cybersecurity networks_cloud_iot information_systems",
    "engineering": (
        "mechanical electrical_electronics chemical_materials aerospace_transport industrial energy_environment"),
    "natural_sciences_math": "mathematics_statistics physics chemistry biology earth_environment",
    "business_economics": (
        "finance_banking marketing management entrepreneurship international_business tourism_hospitality economics"),
    "health_medicine": "medicine dental_medicine pharmacy nursing_care biomedical_research public_health",
    "social_sciences": "psychology sociology political_science anthropology international_relations",
    "humanities_languages": "literature_languages history_philosophy cultural_studies communication_media",
    "arts_design": "visual_arts design music theatre_film_dance",
    "law": "general_law european_international_law public_administration",
    "education": "primary_preschool subject_teaching special_education",
    "architecture_construction": "architecture urban_planning civil_engineering interior_design",
    "agriculture_veterinary": "agriculture veterinary_medicine food_science forestry",
}.items()}
FIELD_QUESTIONS: Dict[str, Definition] = {
    "work_type": _choice(
        "design_innovation analysis_optimization research_development implementation_production"),
    "industries": _several(
        "technology_software automotive_transportation energy_sustainability manufacturing_industry4 "
        "healthcare_medtech finance_insurance public_services", 2),
    "theory_practice": _choice("pure_theory mostly_theory balanced applied_science industry_applications"),
    "environment": _choice("corporate startup consulting family_business social_enterprise"),
    "analytical_creative": _choice("highly_analytical more_analytical balanced more_creative highly_creative"),
    "market": _choice("global regional local"),
    "patient_contact": _choice("high moderate low variable"),
    "work_setting": _choice("office laboratory field_outdoors with_people studio_workshop"),
}
QUESTIONS_BY_FIELD: Dict[str, Tuple[str, ...]] = {
    "computing_it": ("work_type", "industries"),
    "engineering": ("work_type", "industries"),
    "natural_sciences_math": ("theory_practice",),
    "business_economics": ("environment", "analytical_creative", "market"),
    "health_medicine": ("patient_contact", "work_setting"),
    "social_sciences": ("analytical_creative", "work_setting"),
    "humanities_languages": ("analytical_creative", "work_setting"),
    "arts_design": ("analytical_creative", "work_setting"),
    "law": ("work_setting",),
    "education": ("work_setting",),
    "architecture_construction": ("work_setting",),
    "agriculture_veterinary": ("work_setting",),
}


def main_field(answers: Dict[str, Any]) -> Optional[str]:
    """The field that decides the full quiz's questions. A single chosen field is the main one."""
    fields = answers.get("fields")
    return (fields.get("main") or fields["options"][0]) if fields else None


def full_definitions(field: Optional[str]) -> Dict[str, Definition]:
    """The full quiz's questions in order, without the course ratings."""
    if field in SPECIALIZATIONS:
        by_field = {"specialization": SPECIALIZATIONS[field]}
        by_field.update((name, FIELD_QUESTIONS[name]) for name in QUESTIONS_BY_FIELD[field])
    else:
        by_field = {"interest_text": Definition("text")}
    return {**BEFORE_FIELD, **by_field, **AFTER_FIELD}


def quick_questions(language: str) -> List[Dict[str, Any]]:
    return [_question(name, definition, language) for name, definition in QUICK.items()]


def full_questions(
    language: str, field: Optional[str], cities: Sequence[str], courses: Sequence[Tuple[int, str]]
) -> List[Dict[str, Any]]:
    """The full quiz for a main field. `courses` are the IDs and names of the courses to rate."""
    questions = [_question(name, definition, language) for name, definition in full_definitions(field).items()]
    for question in questions:
        if question["type"] == "place":
            question["cities"] = list(cities)
    return questions + [_course_question(id, name, language) for id, name in courses]


def _question(name: str, definition: Definition, language: str) -> Dict[str, Any]:
    text, options = TEXTS[name]
    index = _index(language)
    question: Dict[str, Any] = {
        "id": name, "question": text[index], "type": definition.type, "field": name, "optional": True,
        "options": list(definition.options), "labels": {}, "descriptions": {},
    }
    for option in definition.options:
        texts = options.get(option) or NOT_SURE_TEXT
        question["labels"][option] = texts[index]
        # Label and description in both languages, or labels that need no explanation
        question["descriptions"][option] = texts[index + 2] if len(texts) == 4 else texts[index]
    if definition.max_selections:
        question["max_selections"] = definition.max_selections
    if definition.exclusive:
        question["exclusive"] = list(definition.exclusive)
    if definition.type == "text":
        question["max_length"] = MAX_TEXT_LENGTH
    if definition.type == "grades":
        question["ranges"] = {diploma: list(ranges) for diploma, ranges in GRADE_RANGES.items()}
        question["range_labels"] = {
            diploma: {name: RANGE_LABELS[diploma][name][index] for name in ranges}
            for diploma, ranges in GRADE_RANGES.items()}
    if definition.type == "languages":
        question["levels"] = list(LEVELS)
    return question


def _course_question(id: int, course: str, language: str) -> Dict[str, Any]:
    """Only the course is named, so that students judge the course and not the university."""
    text, options = COURSE_TEXT
    index = _index(language)
    return {
        "id": f"{COURSE_PREFIX}{id}", "question": f"{text[index]}\n\n{course}", "type": "choice",
        "field": "courses", "optional": True, "options": list(COURSE_RATINGS),
        "labels": {rating: options[rating][index] for rating in COURSE_RATINGS},
        "descriptions": {rating: options[rating][index + 2] for rating in COURSE_RATINGS},
    }


def _index(language: str) -> int:
    return 1 if language == "ro" else 0

"""Quiz version 2 as docs/decisions/0017-quiz-v2-questions-and-scoring.md defines it, with the deadlines of 0037.

Copied by hand from the document, never from the code. `not_sure` is left out of the option
lists: every `choice` and `multiple_choice` question has it.
"""
NOT_SURE = "not_sure"

FIELDS = (
    "computing_it natural_sciences_math engineering architecture_construction agriculture_veterinary "
    "health_medicine business_economics social_sciences law education humanities_languages arts_design other"
).split()
SUBJECTS = (
    "mathematics physics chemistry biology computer_science native_language foreign_languages history geography "
    "economics philosophy_social art music sport technology"
).split()
ACTIVITIES = (
    "building_repairing solving_problems experimenting working_with_data helping_caring teaching_explaining "
    "persuading_leading organising_planning writing designing_creating outdoors_nature"
).split()
CAREER_GOALS = ["research_academia", "industry", "entrepreneurship", "public_sector"]
RANGES = {
    "ro_bac": ["9.5_10", "9_9.49", "8_8.99", "7_7.99", "6_6.99"],
    "de_abitur": ["1.0_1.4", "1.5_1.9", "2.0_2.4", "2.5_2.9", "3.0_4.0"],
    "ib": ["40_45", "35_39", "30_34", "24_29"],
    "uk_a_levels": ["a_star_aa_up", "aaa_aab", "abb_bbb", "bbc_ccc", "below_ccc"],
}
BUDGETS = {"up_to_5000": 5000, "up_to_10000": 10000, "up_to_15000": 15000, "up_to_25000": 25000}
COUNTRIES = (
    "AT BE BG HR CY CZ DK EE FI FR DE GR HU IE IT LV LT LU MT NL PL PT RO SK SI ES SE IS LI NO CH GB"
).split()
LANGUAGES = ["en", "ro", "de", "fr", "hu", "es", "it", "nl"]
LEVELS = ["B1", "B2", "C1", "C2", "native"]

TEACHING_FORMATS = [
    "traditional_lectures", "interactive_seminars", "project_based", "self_paced", "case_studies", "laboratory"]
THEORY_PRACTICE = ["pure_theory", "mostly_theory", "balanced", "applied_science", "industry_applications"]
ANALYTICAL = ["highly_analytical", "more_analytical", "balanced", "more_creative", "highly_creative"]
CLASS_SIZES = ["small", "medium", "large"]

# ID: type, options, maximum (None: no maximum), options that exclude the others
QUICK = {
    "degree": ("choice", ["bachelor", "master", "doctorate"], None, []),
    "fields": ("fields", FIELDS, 3, []),
    "subjects": ("multiple_choice", SUBJECTS, 3, []),
    "activities": ("multiple_choice", ACTIVITIES, 3, []),
    "career_goal": ("choice", CAREER_GOALS, None, []),
    "study_preference": ("choice", ["mostly_theory", "mix", "applied_projects", "laboratory"], None, []),
    "grades": ("grades", [*RANGES, "other"], None, []),
    "budget": ("choice", [*BUDGETS, "no_limit"], None, []),
    "countries": ("multiple_choice", [*COUNTRIES, "anywhere"], None, ["anywhere"]),
    "languages": ("languages", LANGUAGES, 5, []),
    "priorities": ("multiple_choice", ["interests", "study_style", "career", "cost", "location"], 2, []),
}
FULL = {
    "teaching_formats": ("multiple_choice", TEACHING_FORMATS, 2, []),
    "class_size": ("choice", CLASS_SIZES, None, []),
    "study_abroad_work": ("choice", ["yes_abroad", "maybe", "no_home"], None, []),
    "combine_fields": ("multiple_choice", [
        "with_business", "with_technology", "with_sciences", "with_humanities_social", "no"], 2, ["no"]),
    "place": ("place", ["big_city", "medium_city", "small_town", "cities", "no_preference"], None, []),
    "support": ("multiple_choice", ["state_funded", "scholarship", "dorm", "none"], None, ["none"]),
    "deal_breakers": ("multiple_choice", [
        "over_budget", "other_country", "entrance_exam", "no_dorm", "none"], None, ["none"]),
    "citizenship": ("choice", ["eu_eea", "swiss", "other"], None, []),
}
BY_FIELD = {
    "work_type": ("choice", [
        "design_innovation", "analysis_optimization", "research_development", "implementation_production"], None, []),
    "industries": ("multiple_choice", [
        "technology_software", "automotive_transportation", "energy_sustainability", "manufacturing_industry4",
        "healthcare_medtech", "finance_insurance", "public_services"], 2, []),
    "theory_practice": ("choice", THEORY_PRACTICE, None, []),
    "environment": ("choice", ["corporate", "startup", "consulting", "family_business", "social_enterprise"], None, []),
    "analytical_creative": ("choice", ANALYTICAL, None, []),
    "market": ("choice", ["global", "regional", "local"], None, []),
    "patient_contact": ("choice", ["high", "moderate", "low", "variable"], None, []),
    "work_setting": ("choice", ["office", "laboratory", "field_outdoors", "with_people", "studio_workshop"], None, []),
}
FIELD_QUESTIONS = {
    "computing_it": ["work_type", "industries"],
    "engineering": ["work_type", "industries"],
    "natural_sciences_math": ["theory_practice"],
    "business_economics": ["environment", "analytical_creative", "market"],
    "health_medicine": ["patient_contact", "work_setting"],
    **dict.fromkeys(["social_sciences", "humanities_languages", "arts_design"], ["analytical_creative", "work_setting"]),
    **dict.fromkeys(["law", "education", "architecture_construction", "agriculture_veterinary"], ["work_setting"]),
}
SPECIALIZATIONS = {
    "computing_it": "software ai_data cybersecurity networks_cloud_iot information_systems".split(),
    "engineering": "mechanical electrical_electronics chemical_materials aerospace_transport industrial energy_environment".split(),
    "natural_sciences_math": "mathematics_statistics physics chemistry biology earth_environment".split(),
    "business_economics": (
        "finance_banking marketing management entrepreneurship international_business tourism_hospitality economics").split(),
    "health_medicine": "medicine dental_medicine pharmacy nursing_care biomedical_research public_health".split(),
    "social_sciences": "psychology sociology political_science anthropology international_relations".split(),
    "humanities_languages": "literature_languages history_philosophy cultural_studies communication_media".split(),
    "arts_design": "visual_arts design music theatre_film_dance".split(),
    "law": "general_law european_international_law public_administration".split(),
    "education": "primary_preschool subject_teaching special_education".split(),
    "architecture_construction": "architecture urban_planning civil_engineering interior_design".split(),
    "agriculture_veterinary": "agriculture veterinary_medicine food_science forestry".split(),
}
COURSE_OPTIONS = ["high", "medium", "low", "none"]

# The parts in the table's order: ID, group, points without the multiplier
PARTS = [
    ("field", "interests", 20), ("courses", "interests", 10), ("subjects", "interests", 8),
    ("activities", "interests", 6), ("combine_fields", "interests", 4),
    ("theory_practice", "study_style", 5), ("teaching_formats", "study_style", 4), ("class_size", "study_style", 3),
    ("career_goal", "career", 4), ("work_preferences", "career", 5), ("work_abroad", "career", 3),
    ("cost", "cost", 8), ("support", "cost", 4),
    ("country", "location", 4), ("city", "location", 4),
    ("grades", "grades", 8),
]
SCORING_VERSION = "quiz-v2-1"

COMMON_KEYS = {"rank", "match_score", "coverage", "components", "grades", "notices", "sample_data"}
UNIVERSITY_KEYS = COMMON_KEYS | {
    "university_id", "university_name", "university_location", "matching_programs", "best_program"}
BEST_PROGRAM_KEYS = {"program_id", "program_name", "degree_level", "field"}
PROGRAM_KEYS = COMMON_KEYS | {
    "program_id", "program_name", "university_name", "university_location", "degree_level", "duration_years",
    "language", "field", "application_deadlines"}


def full_question_ids(main_field):
    """The full quiz's questions for a main field, in order, without the course ratings."""
    by_field = ["specialization", *FIELD_QUESTIONS[main_field]] if main_field in FIELD_QUESTIONS else ["interest_text"]
    general = list(FULL)
    return [*general[:3], *by_field, *general[3:]]

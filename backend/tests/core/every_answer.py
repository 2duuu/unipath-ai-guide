"""Students who answer every question of quiz version 2 and prefer one field, for "Scoring" in docs/decisions/0037-real-programs-in-the-catalog.md.

The options are those of docs/decisions/0017. Every student is invented.
"""
from tests.quiz_v2.contract import BY_FIELD, FIELD_QUESTIONS, FULL, QUICK, SPECIALIZATIONS

# What a program needs before the document promises a score
NEEDED = {"quiz_field", "tuition_eur", "living_costs_eur", "subjects", "activities", "combines"}
PRIORITIES = [["study_style", "career"], ["cost", "location"], ["interests"]]


def every_quick_answer(field, priorities, **changed):
    answers = {
        "degree": "bachelor", "fields": {"options": [field]},
        "subjects": ["history", "art", "sport"], "activities": ["writing", "helping_caring", "outdoors_nature"],
        "career_goal": "public_sector", "study_preference": "mix", "grades": {"diploma": "ro_bac", "range": "8_8.99"},
        "budget": "up_to_10000", "countries": ["NL", "DE", "RO"], "languages": [{"language": "en", "level": "C1"}],
        "priorities": priorities, **changed,
    }
    assert set(answers) == set(QUICK)
    return answers


def every_full_answer(field, **changed):
    by_field = {"specialization": SPECIALIZATIONS[field][0]} if field in SPECIALIZATIONS else {"interest_text": "Synthetic words"}
    for name in FIELD_QUESTIONS.get(field, ()):
        kind, options, *_ = BY_FIELD[name]
        by_field[name] = options[0] if kind == "choice" else options[:1]
    answers = {
        "teaching_formats": ["project_based"], "class_size": "small", "study_abroad_work": "yes_abroad",
        "combine_fields": ["with_business"], **by_field, "place": {"kind": "medium_city"}, "support": ["scholarship", "dorm"],
        "deal_breakers": ["none"], "citizenship": "eu_eea", **changed,
    }
    assert set(answers) == set(FULL) | set(by_field)
    return answers

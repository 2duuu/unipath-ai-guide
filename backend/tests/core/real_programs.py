"""A synthetic source file for the website's catalog, with the right and wrong forms of each fact.

Contract: docs/decisions/0037-real-programs-in-the-catalog.md, "Details for the build", and 0042, "Three kinds of values".
Copied by hand from the documents, never from the code. Every name, address, date and amount is invented.
"""
import copy

UNIVERSITY_KEYS = {"id", "name", "country", "city", "website", "type"}
PROGRAM_KEYS = {"id", "university_id", "name", "degree_level", "field", "facts", "tags"}
OPTIONAL_PROGRAM_KEYS = {"readings", "courses"}
FACT_KEYS = {"value", "source_url", "excerpt", "retrieved_at", "academic_year"}
REQUIRED_TAGS = {"quiz_field", "specializations"}
TAGS = REQUIRED_TAGS | {
    "subjects", "activities", "combines", "analytical_creative", "work_settings", "work_types", "industries", "environments", "markets",
    "patient_contact"}
READINGS = {"theory_practice", "teaching_formats", "class_size", "career_goals"}
COURSES_KEYS = (FACT_KEYS - {"value"}) | {"names"}


def fact(value, **changed):
    return {
        "value": value, "source_url": "https://example.test/program", "excerpt": "Synthetic words on the page",
        "retrieved_at": "2026-12-31", "academic_year": "2027-2028", **changed,
    }


def courses(*names, **changed):
    entry = {**fact(None), "names": list(names), **changed}
    del entry["value"]
    return entry


def deadline(**changed):
    """An entry; None removes a key."""
    entry = {"start": "september", "who": "eu_eea", "round": "regular", "date": "2027-05-01", **changed}
    return {key: value for key, value in entry.items() if value is not None}


NO_YEAR = deadline(date=None, month_day="05-01")

# Values that the contract allows, by the name of the fact
RIGHT = {
    "teaching_language": ["English", "German"],
    "program_page": ["https://example.test/program", "http://example.test/program"],
    "city": ["Othertown"],
    "application_deadlines": [
        [deadline()], [NO_YEAR], [deadline()] * 6,
        [deadline(start=start, who=who, round=round) for start, who, round in (
            ("september", "eu_eea", "early"), ("february", "other", "regular"), ("february", "everyone", "early"))],
        [deadline(opens="2027-01-15")], [deadline(date=None, month_day="07-15", opens="05-15")],
        [{**NO_YEAR, "if": "housing"}, deadline()],
    ],
    "length_semesters": [1, 6, 7, 14],
    "semester_fee_eur": [
        {"amount": 365.1}, {"amount": 0}, {"amount": 100, "includes_ticket": True}, {"amount": 100, "includes_ticket": False}],
    "places": [{"count": 500, "selection": True}, {"count": 500}, {"selection": False}, {}],
    "bac_profiles": [{"accepted": ["real", "uman"], "theoretical_only": True}, {"accepted": ["real"]}],
    "extra_language": [{"language": "de", "level": "A2"}, {"language": "nl"}],
    "tuition_eur": [{"eu_eea": 0}, {"eu_eea": 1000, "swiss": 2000, "other": 3000}],
    "living_costs_eur": [12000, 0, 11400.5],
    "city_population": [250000, 1],
}
# Values that it does not allow
WRONG = {
    "teaching_language": ["Klingon", "en", "", 3, ["English"]],
    "program_page": ["www.example.test", "javascript:alert(1)", "ftp://example.test/program", "https://", "", 3],
    "city": ["", " ", 3, ["Othertown"]],
    "application_deadlines": [
        [], [deadline()] * 7, deadline(), "2027-05-01", ["2027-05-01"], [deadline(), None],
        [deadline(start=None)], [deadline(who=None)], [deadline(round=None)],
        [deadline(start="october")], [deadline(who="swiss")], [deadline(round="late")], [deadline(start=["september"])],
        [deadline(date=None)], [deadline(month_day="05-01")],
        [deadline(date="2027-02-30")], [deadline(date="2027-5-1")], [deadline(date="01.05.2027")], [deadline(date="05-01")],
        [deadline(date="2027-05-01T00:00")], [deadline(date=20270501)],
        *[[deadline(date=None, month_day=day)] for day in ("02-30", "13-01", "00-10", "5-1", "2027-05-01", 501)],
        [deadline(opens="01-15")], [deadline(opens="2027-02-30")], [deadline(date=None, month_day="05-01", opens="2027-01-15")],
        [{**deadline(), "if": "visa"}], [{**deadline(), "if": True}], [deadline(note="Synthetic")],
        [deadline(), deadline(who="swiss")],
    ],
    "length_semesters": [0, 15, -1, 7.5, "7", True, [7]],
    "semester_fee_eur": [
        {}, 365, {"includes_ticket": True}, {"amount": -1}, {"amount": "365"}, {"amount": True},
        {"amount": 365, "includes_ticket": "yes"}, {"amount": 365, "includes_ticket": 1}, {"amount": 365, "currency": "EUR"}],
    "places": [500, [], {"count": -1}, {"count": 1.5}, {"count": "500"}, {"count": True}, {"selection": "yes"}, {"selection": 1},
               {"count": 500, "year": 2027}],
    "bac_profiles": [
        ["real"], {}, {"theoretical_only": True}, {"accepted": "real"}, {"accepted": ["astrology"]}, {"accepted": ["real", 3]},
        {"accepted": ["real"], "theoretical_only": "yes"}, {"accepted": ["real"], "theoretical_only": 1},
        {"accepted": ["real"], "note": "Synthetic"}],
    "extra_language": [
        "de", {}, {"level": "A2"}, {"language": "xx"}, {"language": 3}, {"language": "de", "level": "Z9"},
        {"language": "de", "level": 2}, {"language": "de", "certificate": "Synthetic"}],
    "tuition_eur": [1000, {"eu_eea": -1}, {"eu_eea": "1000"}, {"students": 1000}],
    "living_costs_eur": ["12000", -1, True, [12000], {"amount": 12000}],
    "city_population": [0, -1, 1.5, "250000", True, [250000]],
}
# The same for the tags that are not required
RIGHT_TAGS = {
    "subjects": [["mathematics"], ["physics", "economics", "technology"]],
    "activities": [["solving_problems"], ["writing", "working_with_data"]],
    "combines": [["with_business"], ["with_technology", "with_sciences", "with_humanities_social"]],
    "analytical_creative": ["highly_analytical", "balanced"],
    "work_settings": [["office"], ["laboratory", "field_outdoors", "with_people", "studio_workshop"]],
    "work_types": [["design_innovation"], ["analysis_optimization", "research_development"]],
    "industries": [["finance_insurance"], ["technology_software", "public_services"]],
    "environments": [["corporate"], ["startup", "consulting"]],
    "markets": [["global"], ["regional", "local"]],
    "patient_contact": ["high", "variable"],
}
WRONG_TAGS = {
    "subjects": ["mathematics", ["astrology"], ["mathematics", 3], {"mathematics": True}, None],
    "activities": ["writing", ["astrology"], ["writing", 3], {"writing": True}, None],
    "combines": ["with_business", ["business"], ["with_business", 3], {"with_business": True}, None],
    "analytical_creative": ["creative", ["balanced"], "not_sure", None],
    "work_settings": ["office", ["astrology"], ["office", 3], None],
    "work_types": ["design_innovation", ["astrology"], ["design_innovation", 3], None],
    "industries": ["finance_insurance", ["undecided"], ["finance_insurance", 3], None],
    "environments": ["corporate", ["astrology"], ["corporate", 3], None],
    "markets": ["global", ["astrology"], ["global", 3], None],
    "patient_contact": ["always", ["high"], None],
}
# Values that we chose from words on a page (0042)
RIGHT_READINGS = {
    "theory_practice": ["pure_theory", "mostly_theory", "balanced", "applied_science", "industry_applications"],
    "teaching_formats": [["laboratory"], ["traditional_lectures", "interactive_seminars", "project_based"]],
    "class_size": ["small", "medium", "large"],
    "career_goals": [["industry"], ["research_academia", "entrepreneurship", "public_sector"]],
}
WRONG_READINGS = {
    "theory_practice": ["mix", ["balanced"], "not_sure", 3],
    "teaching_formats": ["laboratory", ["astrology"], ["laboratory", 3]],
    "class_size": ["tiny", ["small"], 25],
    "career_goals": ["industry", ["astrology"], ["industry", 3]],
}
WRONG_COURSE_NAMES = [
    None, [], "Algebra", {"1": "Algebra"}, [f"Course {number}" for number in range(11)], ["Algebra", "Logic", "Algebra"],
    ["Algebra", ""], ["Algebra", " "], [" Algebra"], ["Algebra "], ["Algebra", 3], ["Algebra", None], [["Algebra"]],
]

SOURCE = {
    "universities": [
        {"id": 1000, "name": "Synthetic Alpha", "country": "Netherlands", "city": "Testville",
         "website": "https://alpha.example.test/", "type": "public"},
        {"id": 1001, "name": "Synthetic Beta", "country": "Germany", "city": "Exampleton", "website": "https://beta.example.test/"},
    ],
    "programs": [
        {"id": 1000, "university_id": 1000, "name": "Synthetic Engineering", "degree_level": "bachelor", "field": "stem",
         "facts": {
             "teaching_language": fact("English"),
             "program_page": fact("https://alpha.example.test/engineering", source_url="https://alpha.example.test/engineering"),
             "tuition_eur": fact({"eu_eea": 1234, "other": 5678}, excerpt="Synthetic: 1234 EUR, ăîșț", academic_year="2026-2027"),
             "length_semesters": fact(6),
             "application_deadlines": fact([deadline(), NO_YEAR], retrieved_at="2026-12-30"),
         },
         "tags": {"quiz_field": "engineering", "specializations": ["aerospace_transport"],
                  "subjects": ["mathematics", "physics"], "activities": ["building_repairing"], "combines": ["with_technology"]}},
        # The same name at another university, and an odd number of semesters
        {"id": 1002, "university_id": 1001, "name": "Synthetic Engineering", "degree_level": "bachelor", "field": "stem",
         "facts": {
             "teaching_language": fact("English"), "city": fact("Othertown"), "length_semesters": fact(7),
             "tuition_eur": fact({"eu_eea": 0}), "semester_fee_eur": fact({"amount": 365.1, "includes_ticket": True}),
             "places": fact({}), "bac_profiles": fact({"accepted": ["real"]}), "extra_language": fact({"language": "de"}),
         },
         "tags": {"quiz_field": "computing_it", "specializations": ["software", "ai_data"]}},
        # Next to nothing is known
        {"id": 1003, "university_id": 1001, "name": "Synthetic Studies", "degree_level": "master", "field": "business",
         "facts": {"teaching_language": fact("English")}, "tags": {"quiz_field": "business_economics", "specializations": ["economics"]}},
    ],
}


def source():
    return copy.deepcopy(SOURCE)

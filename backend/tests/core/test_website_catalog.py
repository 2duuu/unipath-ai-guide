"""What the website's catalog holds: data/real_programs.json and data/catalog.db as they are tracked.

Contract: docs/decisions/0037-real-programs-in-the-catalog.md and 0042. Nothing here says that a fact is true;
that needs a comparison with its page. The rules of the build are in test_build_catalog.py.
"""
import json
from datetime import date
from urllib.parse import urlsplit

import pytest

from tests.core.catalog_backend import BACKEND, CATALOG, WEBSITE_CATALOG, BackendCopy, catalog_rows
from tests.core.every_answer import NEEDED, PRIORITIES, every_full_answer, every_quick_answer
from tests.core.real_programs import (
    COURSES_KEYS, FACT_KEYS, OPTIONAL_PROGRAM_KEYS, PROGRAM_KEYS, READINGS, REQUIRED_TAGS, TAGS, UNIVERSITY_KEYS,
)

SOURCE_FILE = BACKEND / "data" / "real_programs.json"
COUNTRIES = {"Netherlands", "Germany"}


@pytest.fixture(scope="module")
def source():
    assert SOURCE_FILE.is_file(), "backend/data/real_programs.json is missing"
    return json.loads(SOURCE_FILE.read_text(encoding="utf-8"))


@pytest.fixture(scope="module")
def catalog():
    return catalog_rows(WEBSITE_CATALOG)


@pytest.fixture(scope="module")
def invented():
    return catalog_rows(CATALOG)


def same(name):
    return " ".join(name.lower().split())


def test_the_tracked_catalog_is_what_the_file_builds(tmp_path, source, catalog):
    from scripts.build_catalog import build_catalog

    build_catalog(SOURCE_FILE, tmp_path / "catalog.db")
    assert catalog_rows(tmp_path / "catalog.db") == catalog


def test_the_file_has_the_contracts_keys_and_programs_in_both_countries(source):
    assert set(source) == {"universities", "programs"}
    for university in source["universities"]:
        assert UNIVERSITY_KEYS - {"type"} <= set(university) <= UNIVERSITY_KEYS, university
    for program in source["programs"]:
        assert PROGRAM_KEYS <= set(program) <= PROGRAM_KEYS | OPTIONAL_PROGRAM_KEYS, program["name"]
        assert REQUIRED_TAGS <= set(program["tags"]) <= TAGS and set(program.get("readings", {})) <= READINGS, program["name"]
        assert all(set(fact) == FACT_KEYS for kind in ("facts", "readings") for fact in program.get(kind, {}).values()), program["name"]
        assert set(program.get("courses", COURSES_KEYS)) == COURSES_KEYS, program["name"]
    countries = {university["id"]: university["country"] for university in source["universities"]}
    assert {countries[program["university_id"]] for program in source["programs"]} == COUNTRIES


def test_every_id_is_1000_or_more(catalog):
    for table in ("universities", "programs"):
        assert catalog[table], f"no {table}"
        assert min(row["id"] for row in catalog[table]) >= 1000


def test_nothing_of_the_test_catalog_is_in_it(catalog, invented):
    """A program's name alone, such as "Computer Science", can be at a real university too."""
    def universities(rows):
        return {same(row[name]) for row in rows["universities"] for name in ("name", "name_en", "name_ro") if row[name]}

    def programs(rows):
        names = {row["id"]: same(row["name"]) for row in rows["universities"]}
        return {(names[row["university_id"]], same(row["name"])) for row in rows["programs"]}

    assert universities(catalog) & universities(invented) == set()
    assert programs(catalog) & programs(invented) == set()
    for table in ("universities", "programs"):
        assert {row["id"] for row in catalog[table]} & {row["id"] for row in invented[table]} == set()
    assert b"Test Monolingual University" not in WEBSITE_CATALOG.read_bytes()


def test_every_university_is_in_the_netherlands_or_germany_and_has_a_program(catalog):
    assert {row["country"] for row in catalog["universities"]} == COUNTRIES
    assert {row["id"] for row in catalog["universities"]} == {row["university_id"] for row in catalog["programs"]}
    for row in catalog["universities"]:
        assert row["city"] and urlsplit(row["website"]).scheme in ("http", "https"), row["name"]


def test_every_program_is_taught_in_english_only(catalog):
    assert {row["language"] for row in catalog["programs"]} == {"English"}


def test_every_value_has_its_source_or_is_our_own_tag(catalog):
    assert {row["basis"] for row in catalog["program_details"]} == {"official", "editorial"}
    for row in catalog["program_details"]:
        where = (row["program_id"], row["name"])
        parts = [row[name] for name in ("source_url", "excerpt", "retrieved_at", "academic_year")]
        if row["basis"] == "editorial" and row["name"] not in READINGS:
            assert row["name"] in TAGS and not any(parts), where
            continue
        assert (row["name"] in READINGS) == (row["basis"] == "editorial"), where
        assert row["name"] not in TAGS and all(part and part.strip() for part in parts), where
        address = urlsplit(row["source_url"])
        assert address.scheme in ("http", "https"), where
        # Addresses for examples and tests are never a university's page.
        assert not address.hostname.endswith((".test", ".example", ".invalid", "example.com", "example.org", "localhost")), where
        assert date(2026, 1, 1) <= date.fromisoformat(row["retrieved_at"]), where


def test_at_least_85_of_the_92_programs_say_how_much_theory_they_have(catalog):
    assert len(catalog["programs"]) >= 92
    assert sum(row["name"] == "theory_practice" for row in catalog["program_details"]) >= 85


def test_the_courses_are_those_of_the_file(source, catalog):
    expected = [
        {"id": program["id"] * 100 + place, "program_id": program["id"], "name": name, "year_of_study": None}
        for program in sorted(source["programs"], key=lambda program: program["id"]) if "courses" in program
        for place, name in enumerate(program["courses"]["names"], 1)]
    assert expected, "no program has courses"
    assert catalog["courses"] == expected


def test_no_column_holds_a_value_without_a_source(catalog):
    """The old columns for tuition, grades, ranks and chances were filled with invented numbers."""
    unsourced = {
        "universities": ("acceptance_rate", "avg_gpa", "tuition_annual_eur", "tuition_eu", "tuition_non_eu", "student_count",
                         "national_rank", "international_rank", "deadlines", "application_requirements"),
        "programs": ("avg_gpa", "acceptance_rate", "tuition_annual_eur", "strength_rating", "accreditation", "teaching_format",
                     "international_opportunities", "theory_practice_balance", "specific_requirements", "required_subjects"),
    }
    for table, columns in unsourced.items():
        for row in catalog[table]:
            assert {name: row[name] for name in columns if row[name] is not None} == {}, row["name"]
    assert catalog["admission_criteria"] == []


def test_the_invented_values_belong_to_none_of_its_programs(catalog):
    ids = {row["id"] for row in catalog["programs"]}
    rows = json.loads((BACKEND / "data" / "sample_program_details.json").read_text(encoding="utf-8"))
    assert not ids & {row["program_id"] for row in rows}


QUIZ = """
def results(*countries, full_answers=(), study_preference=None, rate_first_course=False):
    quick = client.post("/api/submit/initial", json={"quiz_version": 2, "answers": [
        {"question_id": "degree", "answer": "bachelor"}, {"question_id": "countries", "answer": list(countries)},
        {"question_id": "languages", "answer": [{"language": "en", "level": "C1"}]},
        {"question_id": "study_preference", "answer": study_preference}]})
    assert quick.status_code == 200, quick.text
    headers = {"X-Quiz-Profile-Token": quick.json()["profile_token"]}
    asked = client.get("/api/questions/extended", headers=headers)
    assert asked.status_code == 200, asked.text
    courses = [question for question in asked.json()["questions"] if question["id"].startswith("course_interest_")]
    if rate_first_course:
        full_answers = [{"question_id": question["id"], "answer": "high"} for question in courses[:1]]
    full = client.post("/api/submit/extended", json={"answers": list(full_answers)}, headers=headers)
    assert full.status_code == 200, full.text
    return {**full.json(), "courses": courses}

result = {"NL": results("NL"), "DE": results("DE"), "RO": results("RO"),
          "only RO": results("RO", full_answers=[{"question_id": "deal_breakers", "answer": ["other_country"]}]),
          "theory": results("NL", "DE", study_preference="mostly_theory"),
          "practice": results("NL", "DE", study_preference="applied_projects"),
          "course": results("NL", "DE", study_preference="mostly_theory", rate_first_course=True),
          "universities": client.get("/api/universities").json()["universities"]}
"""


@pytest.fixture(scope="module")
def site(tmp_path_factory):
    copy = BackendCopy(tmp_path_factory.mktemp("website"))
    copy.catalog.write_bytes(WEBSITE_CATALOG.read_bytes())
    return copy.start_ok(QUIZ, APP_ENV="production", CATALOG_FILE=None, QUIZ_SAMPLE_DATA=None)


@pytest.mark.parametrize("code, country", [("NL", "Netherlands"), ("DE", "Germany")])
def test_a_quiz_in_production_recommends_programs_of_the_chosen_country_first(site, code, country):
    best = site[code]["matches"][0]
    assert best["university_location"].endswith(country)
    assert best["program_id"] >= 1000
    assert not any(match["sample_data"] for match in [*site[code]["matches"], *site[code]["unranked"]])
    statuses = {fact["status"] for program in site[code]["comparison"]["programs"] for fact in program["facts"].values()}
    assert "verified" in statuses and "sample" not in statuses


def test_a_preference_for_romania_gets_an_answer_without_an_invented_program(site):
    found = [*site["RO"]["matches"], *site["RO"]["unranked"]]
    assert all(match["program_id"] >= 1000 for match in found)


def test_a_student_who_wants_only_romania_learns_that_the_country_is_the_reason(site, catalog):
    body = site["only RO"]
    assert (body["matches"], body["unranked"]) == ([], [])
    bachelors = [row for row in catalog["programs"] if row["degree_level"] == "bachelor"]
    [removed] = [found for found in body["filtered"] if found["filter"] == "other_country"]
    assert removed["only"] == len(bachelors) > 0


def test_the_list_of_universities_names_known_deadlines(site):
    programs = [program for university in site["universities"] for program in university["programs"]]
    assert any(program["application_deadlines"] for program in programs)


def test_two_students_who_differ_only_in_theory_or_practice_get_another_order(site):
    theory, practice = [
        [program["program_id"] for program in site[name]["comparison"]["programs"] if program["rank"]] for name in ("theory", "practice")]
    assert theory, "no program has a score"
    assert site["theory"]["total"] == site["practice"]["total"]  # only the best ones are listed, so these can differ
    assert theory != practice


def test_the_quiz_asks_about_courses_of_the_real_programs_and_a_rated_one_counts(site, catalog):
    names = {row["id"]: row["name"] for row in catalog["courses"]}
    asked = {int(question["id"].removeprefix("course_interest_")): question["question"] for question in site["course"]["courses"]}
    assert 2 <= len(asked) <= 6
    for id, question in asked.items():
        assert question.endswith(names[id])
    rated = next(iter(asked)) // 100
    parts = {program["program_id"]: part for program in site["course"]["comparison"]["programs"]
             for part in program["components"] if part["id"] == "courses"}
    assert (parts[rated]["status"], parts[rated]["points"]) == ("scored", parts[rated]["max_points"])
    assert {part["status"] for id, part in parts.items() if id != rated} == {"not_asked"}


# --- A score for every program that has the facts ---

EVERY_ANSWER = """
def take(quick_answers, full_answers):
    as_list = lambda answers: [{"question_id": id, "answer": answer} for id, answer in answers.items()]
    quick = client.post("/api/submit/initial", json={"quiz_version": 2, "answers": as_list(quick_answers)})
    assert quick.status_code == 200, quick.text
    full = {}
    for name, answers in (("quick", {}), ("full", full_answers)):
        reply = client.post("/api/submit/extended", json={"answers": as_list(answers)},
                            headers={"X-Quiz-Profile-Token": quick.json()["profile_token"]})
        assert reply.status_code == 200, reply.text
        full[name] = {"total": reply.json()["total"], "unranked": [found["program_id"] for found in reply.json()["unranked"]]}
    return full

result = [take(*student) for student in STUDENTS]
"""


def with_the_facts(catalog):
    """The IDs of the bachelor's programs that have, and that lack, what a score needs."""
    known = {}
    for row in catalog["program_details"]:
        if row["name"] != "tuition_eur" or "eu_eea" in row["value"]:
            known.setdefault(row["program_id"], set()).add(row["name"])
    bachelors = {row["id"] for row in catalog["programs"] if row["degree_level"] == "bachelor"}
    have = {id for id in bachelors if NEEDED <= known.get(id, set())}
    return have, bachelors - have


def test_programs_of_both_countries_have_what_a_score_needs(catalog):
    have, _ = with_the_facts(catalog)
    universities = {row["id"]: row["university_id"] for row in catalog["programs"]}
    countries = {row["id"]: row["country"] for row in catalog["universities"]}
    assert {countries[universities[id]] for id in have} == COUNTRIES


def test_a_student_who_answers_everything_gets_a_score_for_every_program_with_the_facts(tmp_path, catalog):
    """After the quick quiz alone, and after the full quiz with a budget."""
    have, lack = with_the_facts(catalog)
    assert have, "no program has what a score needs"
    fields = {row["program_id"]: row["value"] for row in catalog["program_details"] if row["name"] == "quiz_field"}
    chosen = [(field, priorities) for field in sorted({fields[id] for id in have}) for priorities in PRIORITIES]
    copy = BackendCopy(tmp_path)
    copy.catalog.write_bytes(WEBSITE_CATALOG.read_bytes())
    students = [(every_quick_answer(field, priorities), every_full_answer(field)) for field, priorities in chosen]
    results = copy.start_ok(f"STUDENTS = {students!r}\n{EVERY_ANSWER}", APP_ENV="production", CATALOG_FILE=None, QUIZ_SAMPLE_DATA=None)
    for student, found in zip(chosen, results, strict=True):
        of_the_field = {id for id in have | lack if fields[id] == student[0]}
        for quiz, body in found.items():
            assert sum(body["total"].values()) == len(of_the_field), (student, quiz)
            assert set(body["unranked"]) <= lack, (student, quiz)  # the page shows only some of the unranked ones
            assert body["total"]["unranked"] <= len(lack & of_the_field), (student, quiz)

"""`comparison` in GET /api/universities (docs/contracts.md, "Comparison page", "Universities").

Unsourced values are never presented as verified, and tuition and teaching languages are not
shown at all. Synthetic universities in a temporary database.
"""
import pytest

from app.db.database import ProgramDB, SessionLocal, UniversityDB
from tests.core.test_full_quiz_style_location import site  # noqa: F401

FULL = {
    "name": "Synthetic University", "name_en": "Synthetic University (EN)", "country": "Romania", "city": "Iasi",
    "type": "public", "student_count": 23456, "founded_year": 1860, "website": "https://example.com/ro/",
    "description_en": "Synthetic text.",
    # Values without a source that `comparison` must not pass on.
    "languages_offered": ["Romanian", "English"], "english_programs": True, "tuition_annual_eur": 4321,
    "tuition_eu": 4321, "tuition_non_eu": 5432, "national_rank": 17, "international_rank": 801,
    "acceptance_rate": 0.37, "avg_gpa": 3.71,
}
FACTS = {
    "city": "Iasi", "ownership": "public", "student_count": 23456, "founded_year": 1860,
    "teaching_languages": None, "tuition_annual_eur": None,
}


def _fact(value):
    return {
        "value": value, "status": "unknown" if value is None else "not_verified",
        "source_url": None, "retrieved_at": None, "academic_year": None,
    }


def _facts(**changed):
    return {key: _fact(value) for key, value in {**FACTS, **changed}.items()}


def _add(**values):
    with SessionLocal() as db:
        db.add(UniversityDB(
            **{**FULL, **values}, programs=[ProgramDB(name="Synthetic program", field="stem")],
        ))
        db.commit()


def _get(client, query=""):
    response = client.get(f"/api/universities{query}")
    assert response.status_code == 200, response.text
    return response.json()["universities"]


def test_adds_the_six_facts_in_order_and_keeps_every_existing_field(site):
    _add()
    [university] = _get(site)
    comparison = university.pop("comparison")
    # Exactly this: no rank, acceptance rate, GPA, tuition figure or stored language.
    assert comparison == {"facts": _facts(), "official_url": "https://example.com/ro/"}
    assert list(comparison["facts"]) == list(FACTS)
    assert university == {
        "id": 1, "name": "Synthetic University", "name_en": "Synthetic University (EN)", "city": "Iasi",
        "country": "Romania", "description": "Synthetic text.", "description_translations": {"en": "Synthetic text."},
        "tuition_annual_eur": 4321, "tuition_annual_ron": None, "acceptance_rate": 0.37, "student_count": 23456,
        "type": "public", "programs_count": 1, "program_fields": ["stem"], "website": "https://example.com/ro/",
        "national_rank": 17, "programs": [{"id": 1, "name": "Synthetic program", "application_deadlines": None}],
    }


def test_lists_the_programs_by_name_then_id_and_never_the_invented_deadline(site):
    """docs/decisions/0023-track-deadline.md. The name is the one in the results, not `name_en`."""
    names = ["Physics", "Law", "Art", "Law"]
    with SessionLocal() as db:
        db.add(UniversityDB(**FULL, deadlines={"regular": "2031-07-19"}, programs=[
            ProgramDB(name=name, name_en=f"Other {name}", field="stem") for name in names]))
        db.add(UniversityDB(**{**FULL, "name": "University without programs"}, programs=[]))
        db.commit()
    listed = {university["name"]: university for university in _get(site)}
    assert listed["Synthetic University"]["programs"] == [
        {"id": id, "name": name, "application_deadlines": None} for id, name in ((3, "Art"), (2, "Law"), (4, "Law"), (1, "Physics"))]
    assert listed["Synthetic University"]["programs_count"] == 4
    assert listed["University without programs"]["programs"] == []
    assert "2031" not in site.get("/api/universities").text


@pytest.mark.parametrize("column, value, fact, expected", [
    ("type", "private", "ownership", "private"),
    ("type", None, "ownership", None),
    ("type", "", "ownership", None),
    ("type", "research", "ownership", None),
    ("city", None, "city", None),
    ("city", "", "city", None),
    ("city", "  ", "city", None),
    ("student_count", None, "student_count", None),
    ("student_count", 0, "student_count", None),
    ("founded_year", None, "founded_year", None),
    ("founded_year", 0, "founded_year", None),
])
def test_a_missing_blank_or_zero_value_is_unknown(site, column, value, fact, expected):
    _add(**{column: value})
    [university] = _get(site)
    assert university["comparison"]["facts"] == _facts(**{fact: expected})


@pytest.mark.parametrize("website, expected", [
    ("http://example.com", "http://example.com"),
    *[(bad, None) for bad in (None, "", "www.example.com", "//example.com", "ftp://example.com", "javascript:alert(1)")],
])
def test_official_url_is_a_web_address_or_null(site, website, expected):
    _add(website=website)
    [university] = _get(site)
    assert university["comparison"]["official_url"] == expected


def test_filtered_lists_have_it_too(site):
    _add()
    _add(name="Other University", city="Testville")
    [university] = _get(site, "?city=Iasi&field=stem&search=synthetic")
    assert university["comparison"]["facts"] == _facts()

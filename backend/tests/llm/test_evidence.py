"""Evidence: real score components, explicit unknowns, and nothing that must stay private."""
import json
import re

import pytest

from app.llm.provider import FakeProvider
from app.matching.engine import MatchingEngine
from tests.llm.helpers import (
    COMPLETE_ANSWERS,
    COMPONENT_MAXIMA,
    FACTS,
    PROFILE_FIELDS,
    assert_deterministic,
    catalog_university,
    cited,
    evidence_values,
    model_reply,
    points,
    profile_from,
)

CONTRASTING_ANSWERS = {
    "close match": COMPLETE_ANSWERS,
    "poor match": {
        "fields_of_interest": ["law", "education"],
        "career_focus": "industry",
        "academic_level": "below_average",
        "budget_level": "low",
        "location_preference": "outside_europe",
        "language_preference": "english_only",
    },
    "partial match": {
        "fields_of_interest": ["engineering", "law", "business"],
        "career_focus": "research_academia",
        "academic_level": "excellent",
        "budget_level": "medium",
        "location_preference": "europe_abroad",
        "language_preference": "multilingual",
    },
    "nothing answered": {},
}


def explain_one(api, data, answers=COMPLETE_ANSWERS, **university):
    """Explain a saved result that lists a single university."""
    uni = data.university(**university)
    body = assert_deterministic(api.explain(data.scenario([uni], answers)), "disabled")
    return uni, body, body["universities"][0]


@pytest.mark.parametrize("answers", CONTRASTING_ANSWERS.values(), ids=CONTRASTING_ANSWERS)
def test_components_sum_to_the_production_score(disabled_api, data, answers):
    scenario = data.scenario(answers=answers)
    values = evidence_values(assert_deterministic(disabled_api.explain(scenario), "disabled"))

    for uni in scenario.universities:
        expected, _, _ = MatchingEngine().calculate_match_score(
            profile_from(answers), catalog_university(uni.name)
        )
        parts = {name: values[f"uni.{uni.id}.score.{name}"] for name in COMPONENT_MAXIMA}
        for name, maximum in COMPONENT_MAXIMA.items():
            assert parts[name].endswith(f" / {maximum}")
            assert 0 <= points(parts[name]) <= maximum
        total = values[f"uni.{uni.id}.score.total"]
        assert total.endswith(" / 100")
        assert points(total) == pytest.approx(expected, abs=0.1)
        assert sum(map(points, parts.values())) == pytest.approx(expected, abs=0.1)


@pytest.mark.parametrize("profile, expected", [
    ("close match", {"academic": "30 / 30", "fields": "30 / 30", "budget": "20 / 20",
                     "career": "5 / 10", "location": "10 / 10", "total": "95 / 100"}),
    ("poor match", {"academic": "6 / 30", "fields": "0 / 30", "budget": "20 / 20",
                    "career": "6 / 10", "location": "0 / 10", "total": "32 / 100"}),
])
def test_each_component_reports_its_own_points(disabled_api, data, profile, expected):
    uni, body, _ = explain_one(disabled_api, data, CONTRASTING_ANSWERS[profile])
    values = evidence_values(body)
    assert {name: values[f"uni.{uni.id}.score.{name}"] for name in expected} == expected


def test_evidence_holds_exactly_the_agreed_records(disabled_api, data):
    scenario = data.scenario()
    body = assert_deterministic(disabled_api.explain(scenario), "disabled")
    expected = [f"profile.{field}" for field in PROFILE_FIELDS]
    for uni in scenario.universities:
        expected += [f"uni.{uni.id}.score.{name}" for name in [*COMPONENT_MAXIMA, "total"]]
        expected += [f"uni.{uni.id}.fact.{name}" for name in FACTS]
    assert sorted(item["id"] for item in body["evidence"]) == sorted(expected)


def test_known_answers_and_facts_are_reported_as_unverified(disabled_api, data):
    uni, body, explained = explain_one(disabled_api, data)
    values = evidence_values(body)
    assert "engineering" in values["profile.fields_of_interest"]
    for field in set(PROFILE_FIELDS) - {"fields_of_interest"}:
        assert values[f"profile.{field}"] == COMPLETE_ANSWERS[field]
    assert values[f"uni.{uni.id}.fact.city"] == "Testville"
    assert values[f"uni.{uni.id}.fact.tuition_annual_eur"] == "1000"
    assert values[f"uni.{uni.id}.fact.avg_gpa"] == "3.5"
    for language in ("Romanian", "English"):
        assert language in values[f"uni.{uni.id}.fact.languages_offered"]
    facts = [item for item in body["evidence"] if ".fact." in item["id"]]
    assert all((f["source"], f["retrieved_at"], f["verified"]) == (None, None, False) for f in facts)
    assert explained["missing_data"] == []


@pytest.mark.parametrize("fact, missing_value, note, uses_default", [
    ("city", None, r"city|location", False),
    ("tuition_annual_eur", None, r"tuition|cost", True),
    ("languages_offered", None, r"language", False),
    ("languages_offered", [], r"language", False),
    ("avg_gpa", None, r"gpa|grade", True),
])
def test_missing_fact_is_unknown_and_noted(disabled_api, data, fact, missing_value, note, uses_default):
    uni, body, explained = explain_one(disabled_api, data, **{fact: missing_value})
    assert evidence_values(body)[f"uni.{uni.id}.fact.{fact}"] == "unknown"
    assert_noted(explained, note, uses_default)


def test_missing_tuition_is_not_presented_as_a_budget_match(disabled_api, data):
    """The engine scores missing tuition as 0 EUR, which gives full budget points."""
    uni, _, explained = explain_one(disabled_api, data, tuition_annual_eur=None)
    assert f"uni.{uni.id}.score.budget" not in cited(explained["reasons"])


@pytest.mark.parametrize("answer", [None, "synthetic unrecognised answer"], ids=["unanswered", "unrecognised"])
@pytest.mark.parametrize("field, component, note, uses_default", [
    ("fields_of_interest", "fields", r"field|interest", False),
    ("career_focus", "career", r"career", False),
    ("academic_level", "academic", r"academic", True),
    ("budget_level", "budget", r"budget", True),
    ("location_preference", "location", r"location", False),
    ("language_preference", None, r"language", False),
])
def test_missing_answer_is_unknown_and_noted(
    disabled_api, data, field, component, note, uses_default, answer
):
    answers = {key: value for key, value in COMPLETE_ANSWERS.items() if key != field}
    if answer:
        answers[field] = answer
    uni, body, explained = explain_one(disabled_api, data, answers)
    assert evidence_values(body)[f"profile.{field}"] == "unknown"
    assert_noted(explained, note, uses_default)
    if component:
        assert f"uni.{uni.id}.score.{component}" not in cited(explained["reasons"])


@pytest.mark.parametrize("answers", [
    None,
    [],
    {"budget_level": 5, "career_focus": {"nested": "industry"}, "fields_of_interest": [["stem"], None]},
], ids=["null", "not an object", "wrong types"])
def test_malformed_saved_answers_are_unknown(disabled_api, data, answers):
    _, body, _ = explain_one(disabled_api, data, answers)
    values = evidence_values(body)
    assert {values[f"profile.{field}"] for field in PROFILE_FIELDS} == {"unknown"}


def test_private_and_excluded_data_reaches_neither_the_response_nor_the_provider(api, data):
    private = {
        "name": "Synthetic Studentname",
        "email": "synthetic.student@example.test",
        "career_goals": "synthetic-career-goals",
        "age": 87,
    }
    uni = data.university(acceptance_rate=0.4321, description_en="synthetic-description about research")
    scenario = data.scenario(
        [uni], {**COMPLETE_ANSWERS, "comments": "synthetic-free-text", "learning_style": "theoretical"}, **private
    )
    provider = FakeProvider([json.dumps(model_reply([uni]))])
    api.configure(provider)

    response = api.explain(scenario)

    assert response.json()["method"] == "llm"
    [request] = provider.requests
    forbidden = [
        private["name"], private["email"], private["career_goals"], str(scenario.student_id),
        "synthetic-description", "synthetic-free-text", "theoretical", "0.4321", "43.21", "acceptance_rate",
        "match_type",
    ]
    for payload in (request.user, json.dumps(response.json())):
        assert [text for text in forbidden if text in payload] == []
        assert not re.search(r'"(safety|target|reach)"|\b(safety|target|reach) school', payload)
    assert [text for text in forbidden[:8] if text in request.system] == []


def assert_noted(university, pattern, uses_default):
    notes = [note for note in university["missing_data"] if re.search(pattern, note, re.IGNORECASE)]
    assert notes, university["missing_data"]
    if uses_default:
        assert any(re.search(r"neutral|default", note, re.IGNORECASE) for note in notes), notes

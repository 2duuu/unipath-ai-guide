"""Explanations without a model, and the saved ranking they must keep."""
import json

import pytest

from app.llm.provider import FakeProvider
from tests.llm.helpers import (
    ADMISSION_WORDING,
    COMPLETE_ANSWERS,
    Uni,
    all_statements,
    assert_deterministic,
    cited,
    evidence_values,
    model_reply,
    points,
    university_statements,
)


@pytest.mark.parametrize("answers", [
    COMPLETE_ANSWERS,
    {**COMPLETE_ANSWERS, "location_preference": "outside_europe", "academic_level": "below_average"},
    {},
], ids=["close match", "poor match", "nothing answered"])
def test_statements_are_grounded_and_make_no_admission_claims(disabled_api, data, answers):
    body = assert_deterministic(disabled_api.explain(data.scenario(answers=answers)), "disabled")
    for statement in all_statements(body):
        assert statement["text"].strip()
        assert statement["evidence_ids"], statement
        assert not ADMISSION_WORDING.search(statement["text"]), statement
    for university in body["universities"]:
        own = ("profile.", f"uni.{university['university_id']}.")
        assert all(i.startswith(own) for i in cited(university_statements(university)))


def test_reasons_and_tradeoffs_follow_the_score_components(disabled_api, data):
    uni = data.university(country="Germany", programs=("engineering",))
    body = assert_deterministic(disabled_api.explain(data.scenario([uni])), "disabled")
    reasons = cited(body["universities"][0]["reasons"])
    tradeoffs = cited(body["universities"][0]["tradeoffs"])
    full, zero = {f"uni.{uni.id}.score.budget", f"uni.{uni.id}.score.fields"}, f"uni.{uni.id}.score.location"
    assert full <= reasons and not full & tradeoffs
    assert zero in tradeoffs and zero not in reasons


@pytest.mark.parametrize("career, description, target", [
    ("research_academia", "A synthetic record.", "reasons"),  # only the word "University" in the name matches
    ("industry", "A synthetic record about industry.", "reasons"),
    ("industry", "A synthetic record.", "tradeoffs"),
])
def test_career_statement_describes_only_the_keyword_match(disabled_api, data, career, description, target):
    uni = data.university(description_en=description)
    scenario = data.scenario([uni], {**COMPLETE_ANSWERS, "career_focus": career})
    body = assert_deterministic(disabled_api.explain(scenario), "disabled")
    [text] = [
        s["text"] for s in body["universities"][0][target] if f"uni.{uni.id}.score.career" in s["evidence_ids"]
    ]
    for word in ("keyword", "name", "description"):
        assert word in text.lower()
    assert "related to your career" not in text


def test_repeated_calls_return_the_same_explanation(disabled_api, data):
    scenario = data.scenario()
    first, second = disabled_api.explain(scenario), disabled_api.explain(scenario)
    assert_deterministic(first, "disabled")
    assert first.json() == second.json()


@pytest.mark.parametrize("use_llm", [True, False], ids=["llm", "deterministic"])
def test_saved_order_is_kept_when_current_scores_disagree(api, data, use_llm):
    weaker = data.university(programs=("law",), country="Germany", tuition_annual_eur=20000)
    stronger = data.university()
    scenario = data.scenario([weaker, stronger])
    api.configure(FakeProvider([json.dumps(model_reply([weaker, stronger]))]) if use_llm else None, enabled=use_llm)

    body = api.explain(scenario).json()

    assert body["method"] == ("llm" if use_llm else "deterministic")
    values = evidence_values(body)
    scores = [points(values[f"uni.{u.id}.score.total"]) for u in (weaker, stronger)]
    assert scores[0] < scores[1], "the fixture must contradict the saved order"
    assert [(u["rank"], u["university_id"], u["university_name"]) for u in body["universities"]] == [
        (1, weaker.id, weaker.name),
        (2, stronger.id, stronger.name),
    ]


@pytest.mark.parametrize("use_llm", [True, False], ids=["llm", "deterministic"])
def test_university_no_longer_in_the_catalog_keeps_its_place(api, data, use_llm):
    first, last = data.university(), data.university()
    removed = Uni(None, "Synthetic Removed University")
    scenario = data.scenario([first, removed, last])
    api.configure(FakeProvider([json.dumps(model_reply([first, last]))]) if use_llm else None, enabled=use_llm)

    body = api.explain(scenario).json()

    assert body["method"] == ("llm" if use_llm else "deterministic")
    assert [(u["rank"], u["university_id"]) for u in body["universities"]] == [
        (1, first.id), (2, None), (3, last.id),
    ]
    missing = body["universities"][1]
    assert missing["university_name"] == removed.name
    assert (missing["reasons"], missing["tradeoffs"]) == ([], [])
    assert missing["missing_data"]


@pytest.mark.parametrize("saved", [["Synthetic Removed University"], [], None], ids=["removed", "empty", "null"])
def test_no_known_university_is_insufficient_evidence_without_a_call(api, data, saved):
    provider = FakeProvider(["unused"])
    api.configure(provider)
    student_id = data.student()
    result_id = data.quiz_result(student_id, saved)

    body = assert_deterministic(api.post(student_id, {"quiz_result_id": result_id}), "insufficient_evidence")

    assert provider.requests == []
    assert [u["university_name"] for u in body["universities"]] == (saved or [])

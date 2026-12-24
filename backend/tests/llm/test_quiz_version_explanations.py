"""An explanation uses the rules of the quiz version that gave the result.

Contract: docs/decisions/0016-quiz-versions.md, rule 7.
"""
import json

import pytest

from app.db.database import QuizResultDB
from app.llm.provider import FakeProvider
from app.matching.engine import MatchingEngine
from tests.core.synthetic_quiz_version import QUICK_QUESTION, SECOND, register_second_version
from tests.llm.helpers import COMPLETE_ANSWERS, assert_deterministic, evidence_values, model_reply

CANNOT_BE_EXPLAINED = {"detail": "This result cannot be explained"}
FORBIDDEN = {"detail": "Your package does not include this feature"}
NOT_FOUND = {"detail": "Quiz result not found"}


def set_version(data, scenario, version, **values):
    row = data.db.get(QuizResultDB, scenario.result_id)
    for name, value in {"quiz_version": version, **values}.items():
        assert hasattr(QuizResultDB, name), f"saved results have no {name}"
        setattr(row, name, value)
    data.db.commit()
    return scenario


@pytest.fixture
def provider(api, data):
    """A provider whose answer would be accepted, so only the version can prevent a call."""
    fake = FakeProvider([lambda _request: json.dumps(model_reply(fake.universities))])
    api.configure(fake)
    return fake


@pytest.mark.parametrize("available", [True, False], ids=["not-explainable", "no-longer-available"])
def test_a_version_without_explanations_is_refused_without_a_provider_call(
        api, data, provider, monkeypatch, available):
    if available:
        register_second_version(monkeypatch, explainable=False)
    scenario = set_version(data, data.scenario(), SECOND)
    provider.universities = scenario.universities

    response = api.explain(scenario)

    assert (response.status_code, response.json()) == (409, CANNOT_BE_EXPLAINED)
    assert provider.requests == []
    assert data.usage(scenario.student_id) == []


def test_a_version_2_result_is_refused_without_a_provider_call(api, data, provider):
    """The real version 2: docs/decisions/0017, "Storage"."""
    scenario = set_version(data, data.scenario(), 2, quiz_answers={"budget": "up_to_5000"})
    provider.universities = scenario.universities
    response = api.explain(scenario)
    assert (response.status_code, response.json()) == (409, CANNOT_BE_EXPLAINED)
    assert provider.requests == []


def test_the_package_and_the_owner_are_checked_first(api, data, provider, monkeypatch):
    register_second_version(monkeypatch, explainable=False)
    free = set_version(data, data.scenario(tier="free"), SECOND)
    foreign = set_version(data, data.scenario(), SECOND)
    refused = api.explain(free)
    assert (refused.status_code, refused.json()) == (403, FORBIDDEN)
    hidden = api.post(data.student(), {"quiz_result_id": foreign.result_id})
    assert (hidden.status_code, hidden.json()) == (404, NOT_FOUND)


@pytest.mark.parametrize("version", [None, 1])
def test_version_1_results_are_explained_as_before_whatever_the_setting(api, data, provider, monkeypatch, version):
    scenario = data.scenario()
    provider.universities = scenario.universities
    before = api.explain(scenario).json()
    assert before["method"] == "llm"

    register_second_version(monkeypatch, explainable=False)
    monkeypatch.setenv("QUIZ_VERSION", str(SECOND))
    set_version(data, scenario, version)
    response = api.explain(scenario)
    assert (response.status_code, response.json()) == (200, before)


class OtherAcademicRule(MatchingEngine):
    def _score_academic_level(self, profile, university):
        return 0.1


def test_an_explainable_version_uses_its_own_questions_and_scores(disabled_api, data, monkeypatch):
    register_second_version(monkeypatch, explainable=True, university_engine=OtherAcademicRule)
    first = data.scenario()
    second = set_version(data, data.scenario(universities=first.universities), SECOND, quiz_answers={QUICK_QUESTION: ["business"]})
    university = first.universities[0].id

    explained = {}
    for version, scenario in ((1, first), (2, second)):
        explained[version] = evidence_values(assert_deterministic(disabled_api.explain(scenario), "disabled"))

    assert explained[1]["profile.fields_of_interest"] == ", ".join(COMPLETE_ANSWERS["fields_of_interest"])
    assert explained[2]["profile.fields_of_interest"] == "business"
    assert explained[1][f"uni.{university}.score.academic"] != "3 / 30"
    assert explained[2][f"uni.{university}.score.academic"] == "3 / 30"

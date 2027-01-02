"""Explanations of version 1: open to everyone who is signed in, with the points of every part.

Contract: docs/decisions/0028-free-explanations.md, without its locks since 0040-two-packages.md. Version 2 is in
tests/quiz_v2/test_explanations.py, and 401 without an account in test_http_contract.py.
"""
import json

import pytest

from app.db.database import StudentProfileDB
from app.llm.config import LLMSettings
from app.llm.provider import FakeProvider
from tests.core.access_contract import FREE_TIERS, PAID_TIERS
from tests.llm.helpers import COMPLETE_ANSWERS, assert_deterministic, evidence_values, model_reply

PARTS = {"academic", "fields", "budget", "career", "location", "total"}
# Every question answered, so that every kind of statement appears in one of the two universities.
ANSWERS = {**COMPLETE_ANSWERS, "career_focus": "industry"}


@pytest.fixture
def scenario(data):
    return data.scenario(answers=ANSWERS)


@pytest.fixture
def set_package(data, scenario):
    def change(tier):
        # An update, because the model's default would replace an empty package.
        data.db.query(StudentProfileDB).filter_by(id=scenario.student_id).update({"package_tier": tier})
        data.db.commit()
    return change


def _scores(evidence):
    return {item["id"].split(".")[-1] for item in evidence if ".score." in item["id"]}


def test_every_package_gets_the_same_explanation_with_all_points(disabled_api, scenario, set_package):
    set_package("free")
    free = assert_deterministic(disabled_api.explain(scenario), "disabled")
    assert {id.split(".")[-1] for id in evidence_values(free) if ".score." in id} == PARTS
    for tier in [*FREE_TIERS, *PAID_TIERS]:
        set_package(tier)
        assert assert_deterministic(disabled_api.explain(scenario), "disabled") == free, tier


def test_the_request_to_a_provider_is_the_same_for_every_package(api, scenario, set_package):
    provider = FakeProvider([json.dumps(model_reply(scenario.universities))])
    api.configure(provider, monthly_token_limits=dict.fromkeys(["free", *PAID_TIERS], 1_000_000))
    for tier in ("free", "decision_clarity", "application_prep"):
        set_package(tier)
        body = api.explain(scenario).json()
        assert body.get("method") == "llm", (tier, body)
        assert _scores(json.loads(provider.requests[-1].user)["evidence"]) == PARTS, tier
    first, *others = [(request.system, request.user) for request in provider.requests]
    assert others == [first, first]


# --- The monthly limit ---


@pytest.mark.parametrize("tier", FREE_TIERS)
def test_a_free_student_has_the_limit_of_the_free_package(api, data, scenario, set_package, tier):
    """With the limits that a server has without any setting. The package that is gone has no limit of its own."""
    set_package(tier)
    provider = FakeProvider([json.dumps(model_reply(scenario.universities))])
    api.configure(provider, monthly_token_limits=LLMSettings().monthly_token_limits)
    assert api.explain(scenario).json().get("method") == "llm"

    data.add_usage(scenario.student_id, 10_000)
    assert_deterministic(api.explain(scenario), "budget_exceeded")
    assert len(provider.requests) == 1

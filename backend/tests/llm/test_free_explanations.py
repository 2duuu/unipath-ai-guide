"""Explanations of version 1 for a free student: open to everyone, without the points of locked parts.

Contract: docs/decisions/0028-free-explanations.md. A basic answer is compared as a whole with the full answer to the
same request, so a leak anywhere in it fails. Version 2 is in tests/quiz_v2/test_explanations.py.
"""
import json
import re

import pytest

from app.db.database import StudentProfileDB
from app.llm.config import LLMSettings
from app.llm.provider import FakeProvider
from tests.core.access_contract import FREE_TIERS, FULL_TIERS
from tests.llm.helpers import (
    COMPLETE_ANSWERS, all_statements, assert_deterministic, cited, evidence_values, model_reply)

LOCKED = re.compile(r"uni\.\d+\.score\.(?!(fields|total)\b)")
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


def basic_of(full):
    """The same answer without the locked evidence and its citations."""
    def unlocked(statements):
        return [{**each, "evidence_ids": [id for id in each["evidence_ids"] if not LOCKED.match(id)]} for each in statements]

    [summary] = unlocked([full["summary"]])
    return {
        **full, "summary": summary,
        "universities": [
            {**each, "reasons": unlocked(each["reasons"]), "tradeoffs": unlocked(each["tradeoffs"])}
            for each in full["universities"]],
        "evidence": [item for item in full["evidence"] if not LOCKED.match(item["id"])],
    }


def reply_without_locked(universities):
    reply = model_reply(universities)
    for each in reply["universities"]:
        for statement in each["reasons"] + each["tradeoffs"]:
            statement["evidence_ids"] = ["profile.budget_level"]
    return json.dumps(reply)


def test_the_package_of_each_request_decides_whether_locked_points_are_in_it(disabled_api, scenario, set_package):
    """Up and down, also with a package that is empty or unknown. Nothing else in the answer changes."""
    def explain():
        return assert_deterministic(disabled_api.explain(scenario), "disabled")

    full = explain()
    scores = {id.split(".")[-1] for id in evidence_values(full) if ".score." in id}
    assert scores == {"academic", "fields", "budget", "career", "location", "total"}
    assert {id.split(".")[-1] for id in cited(all_statements(full)) if LOCKED.match(id)} == scores - {"fields", "total"}
    basic = basic_of(full)
    assert all(statement["evidence_ids"] for statement in all_statements(basic))

    for free, paid in zip(FREE_TIERS, [*FULL_TIERS, *FULL_TIERS]):
        set_package(free)
        assert explain() == basic, free
        set_package(paid)
        assert explain() == full, paid


def test_the_request_to_a_provider_has_the_locked_points_only_with_the_package(api, scenario, set_package):
    provider = FakeProvider([reply_without_locked(scenario.universities)])
    api.configure(provider, monthly_token_limits=dict.fromkeys(["free", *FULL_TIERS], 1_000_000))

    def request_for(tier):
        set_package(tier)
        body = api.explain(scenario).json()
        assert body.get("method") == "llm", body
        request = provider.requests[-1]
        return body, request.system, json.loads(request.user)

    _, system, full = request_for("decision_clarity")
    body, basic_system, basic = request_for("free")
    assert [item for item in full["evidence"] if LOCKED.match(item["id"])]
    # The whole request, so that the points are not under another name either.
    assert (basic_system, basic) == (
        system, {**full, "evidence": [item for item in full["evidence"] if not LOCKED.match(item["id"])]})
    assert not LOCKED.search(json.dumps(body))


def test_an_answer_of_the_model_that_names_a_locked_part_is_rejected(api, scenario, set_package):
    set_package("free")
    provider = FakeProvider([json.dumps(model_reply(scenario.universities))])
    api.configure(provider, monthly_token_limits={"free": 1_000_000})
    body = assert_deterministic(api.explain(scenario), "invalid_output")
    assert len(provider.requests) == 1
    assert not LOCKED.search(json.dumps(body))


# --- The monthly limit ---


@pytest.mark.parametrize("tier", FREE_TIERS)
def test_a_free_student_has_the_limit_of_the_free_package(api, data, scenario, set_package, tier):
    """With the limits that a server has without any setting."""
    set_package(tier)
    provider = FakeProvider([reply_without_locked(scenario.universities)])
    api.configure(provider, monthly_token_limits=LLMSettings().monthly_token_limits)
    assert api.explain(scenario).json().get("method") == "llm"

    data.add_usage(scenario.student_id, 10_000)
    body = assert_deterministic(api.explain(scenario), "budget_exceeded")
    assert len(provider.requests) == 1
    assert not LOCKED.search(json.dumps(body))

"""Validation of the model's answer: one accepted path, and every rejection rule on its own."""
import json
import logging

import pytest

from app.llm.provider import FakeProvider
from tests.llm.helpers import assert_deterministic, evidence_values, logged_text, model_reply

MARKER = "zzrejectedzz"


def first_reason(reply):
    return reply["universities"][0]["reasons"][0]


def say(text, *evidence_ids):
    """Replace the first reason's text, and its citations if any are given."""

    def change(reply, ids):
        first_reason(reply)["text"] = f"{text} {MARKER}"
        if evidence_ids:
            first_reason(reply)["evidence_ids"] = [i.format(*ids) for i in evidence_ids]

    return change


def cite(*evidence_ids):
    def change(reply, ids):
        first_reason(reply)["evidence_ids"] = [i.format(*ids) for i in evidence_ids]

    return change


REJECTED_ANSWERS = {
    # Missing or extra fields
    "missing summary": lambda reply, ids: reply.pop("summary"),
    "missing tradeoffs": lambda reply, ids: reply["universities"][0].pop("tradeoffs"),
    "missing evidence_ids": lambda reply, ids: first_reason(reply).pop("evidence_ids"),
    "extra top-level field": lambda reply, ids: reply.update(note=MARKER),
    "model-written missing_data": lambda reply, ids: reply["universities"][0].update(missing_data=[MARKER]),
    "model-written score": lambda reply, ids: reply["universities"][0].update(score=100),
    "extra statement field": lambda reply, ids: first_reason(reply).update(confidence="high"),
    # Universities
    "changed order": lambda reply, ids: reply["universities"].reverse(),
    "omitted university": lambda reply, ids: reply["universities"].pop(),
    "repeated university": lambda reply, ids: reply["universities"].append(reply["universities"][0]),
    "invented university": lambda reply, ids: reply["universities"][1].update(university_id=2_000_000_000),
    # Citations
    "no citation": cite(),
    "unknown citation": cite("uni.{0}.score.budget", "uni.{0}.fact.ranking"),
    "excluded data cited": cite("profile.email"),
    "another university's evidence": cite("uni.{0}.score.budget", "uni.{1}.score.budget"),
    "unknown citation in the summary": lambda reply, ids: reply["summary"].update(evidence_ids=["uni.0.score.total"]),
    # Numbers
    "invented number": say("The yearly cost is 4321 EUR.", "uni.{0}.fact.tuition_annual_eur"),
    "number from uncited evidence": say("The yearly cost is 1000 EUR.", "uni.{0}.score.budget"),
    "invented percentage": say("This is a 99% match."),
    "invented number in the summary": lambda reply, ids: reply["summary"].update(text=f"Ranked 77th. {MARKER}"),
    # Admission predictions and guarantees
    "guarantee": say("Your place is guaranteed."),
    "guarantee in capitals": say("ADMISSION IS GUARANTEED."),
    "chance of admission": say("You have a high chance of admission."),
    "probability of acceptance": say("The probability of acceptance is high."),
    "likely to be admitted": say("You are likely to be admitted."),
    "will be accepted": say("You will be accepted here."),
    "safety school": say("This is a safety school for you."),
    "prediction in the summary": lambda reply, ids: reply["summary"].update(text=f"You will be admitted. {MARKER}"),
    "prediction in a tradeoff": lambda reply, ids: reply["universities"][1]["tradeoffs"][0].update(
        text=f"You have a low chance of admission. {MARKER}"
    ),
    # Links and markup
    "https link": say("Apply at https://apply.example.test now."),
    "http link": say("Apply at http://apply.example.test now."),
    "www link": say("Apply at www.example.test now."),
    "script": say("<script>alert('x')</script>"),
    "image": say("<img src=x onerror=alert('x')>"),
    "formatting tag": say("A <b>great</b> option."),
}


@pytest.fixture
def scenario(data):
    return data.scenario()


def test_valid_answer_is_used_and_missing_data_stays_ours(api, data):
    unis = [data.university(tuition_annual_eur=None), data.university()]
    reply = model_reply(unis, MARKER)
    provider = FakeProvider([json.dumps(reply)])
    api.configure(provider, max_output_tokens=777)

    body = api.explain(data.scenario(unis)).json()

    assert (body["method"], body["fallback_reason"]) == ("llm", None)
    assert body["summary"] == reply["summary"]
    for returned, written in zip(body["universities"], reply["universities"], strict=True):
        assert {key: returned[key] for key in written} == written
    assert body["universities"][0]["missing_data"]
    assert body["universities"][1]["missing_data"] == []
    [request] = provider.requests
    assert request.max_output_tokens == 777


def test_evidence_is_sent_as_json_in_the_user_message_only(api, scenario):
    provider = FakeProvider([json.dumps(model_reply(scenario.universities))])
    api.configure(provider)
    body = api.explain(scenario).json()
    [request] = provider.requests
    json.loads(request.user)
    for evidence_id in evidence_values(body):
        assert evidence_id in request.user
        if evidence_id.startswith("uni."):
            assert evidence_id not in request.system


@pytest.mark.parametrize("text, evidence_id", [
    ("The yearly cost is 1000 EUR.", "uni.{}.fact.tuition_annual_eur"),
    ("It earned 20 of 20 budget points.", "uni.{}.score.budget"),
    ("The average grade is 3.5 there.", "uni.{}.fact.avg_gpa"),
])
def test_numbers_found_in_the_cited_evidence_are_accepted(api, scenario, text, evidence_id):
    reply = model_reply(scenario.universities)
    first_reason(reply).update(text=text, evidence_ids=[evidence_id.format(scenario.universities[0].id)])
    api.configure(FakeProvider([json.dumps(reply)]))
    assert api.explain(scenario).json()["method"] == "llm"


@pytest.mark.parametrize("change", REJECTED_ANSWERS.values(), ids=REJECTED_ANSWERS)
def test_answer_that_breaks_one_rule_is_rejected(api, scenario, caplog, change):
    reply = model_reply(scenario.universities, MARKER)
    change(reply, [u.id for u in scenario.universities])
    assert_rejected(api, scenario, caplog, json.dumps(reply))


@pytest.mark.parametrize("wrap", [
    lambda answer: MARKER,
    lambda answer: "",
    lambda answer: answer[:-2],
    lambda answer: f"[{answer}]",
    lambda answer: f"```json\n{answer}\n```",
    lambda answer: f"Here is the explanation: {answer}",
], ids=["prose", "empty", "truncated", "array", "code fence", "leading text"])
def test_answer_that_is_not_a_plain_json_object_is_rejected(api, scenario, caplog, wrap):
    assert_rejected(api, scenario, caplog, wrap(json.dumps(model_reply(scenario.universities, MARKER))))


def assert_rejected(api, scenario, caplog, answer):
    """Falls back without a retry, and none of the answer is shown or logged."""
    provider = FakeProvider([answer])
    api.configure(provider)
    with caplog.at_level(logging.DEBUG):
        response = api.explain(scenario)
    body = assert_deterministic(response, "invalid_output")
    assert [u["university_id"] for u in body["universities"]] == [u.id for u in scenario.universities]
    assert MARKER not in response.text
    assert MARKER not in logged_text(caplog)
    assert len(provider.requests) == 1

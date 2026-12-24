"""Invalid answers are refused without repeating them, and skipped ones count as unanswered.

Contract: docs/decisions/0017-quiz-v2-questions-and-scoring.md, "Question format" and "Storage".
"""
import json
import logging

import pytest

from app.db.database import SessionLocal, StudentProfileDB
from tests.quiz_v2.comparison_contract import results_in
from tests.quiz_v2.contract import BY_FIELD, FULL, QUICK
from tests.quiz_v2.helpers import SUBMIT_FULL, SUBMIT_QUICK, add_university, ok, only, part, program

PRIVATE = "zz_private_answer"
FOUR_SUBJECTS = ["mathematics", "physics", "chemistry", "biology"]


@pytest.fixture(autouse=True)
def catalog(database):
    """One program, with enough known values to be ranked, so its courses can be rated."""
    add_university(1, program(1, {
        "quiz_field": "engineering", "subjects": ["mathematics"], "activities": ["writing"],
        "career_goals": ["industry"], "theory_practice": "balanced",
    }, courses=[1, 2, 3]))


def _leaked(response, answer, question_id):
    """The answer's own words that the response repeats."""
    if isinstance(answer, dict):
        words = [word for value in answer.values() for word in (value if isinstance(value, list) else [value])]
    else:
        words = answer if isinstance(answer, list) else [answer]
    words = [str(value) for word in words for value in (word.values() if isinstance(word, dict) else [word])]
    return [word for word in words if len(word) > 4 and word not in question_id and word in response.text]


def _assert_refused(response, question_id, answer, database, before):
    assert response.status_code == 422, response.text
    assert question_id in response.text
    assert _leaked(response, answer, question_id) == []
    assert database.rows() == before


# --- Invalid answers ---

CHOICES = [name for name, (kind, *_) in {**QUICK, **FULL, **BY_FIELD}.items() if kind == "choice"]
SEVERAL = [name for name, (kind, *_) in {**QUICK, **FULL, **BY_FIELD}.items() if kind == "multiple_choice"]


def _generic_cases(questions):
    """Mistakes that any question of a type can have."""
    for name, (kind, options, maximum, exclusive) in questions.items():
        if kind == "choice":
            yield from ((name, answer) for answer in (PRIVATE, [options[0]], {"options": options[0]}, 12345, True))
        if kind == "multiple_choice":
            free = [option for option in options if option not in exclusive]
            yield from ((name, answer) for answer in (
                PRIVATE, [PRIVATE], [free[0], PRIVATE], [free[0], free[0]], [[free[0]]], {"options": [free[0]]}, 12345))
            yield from ((name, [free[0], option]) for option in ("not_sure", *exclusive))
            if maximum:
                yield name, free[:maximum + 1]


QUICK_INVALID = [
    *_generic_cases(QUICK),
    ("fields", PRIVATE),
    ("fields", ["engineering"]),
    ("fields", {"options": "engineering"}),
    ("fields", {"options": [PRIVATE], "main": PRIVATE}),
    ("fields", {"options": ["engineering", "engineering"], "main": "engineering"}),
    ("fields", {"options": ["engineering", "education", "humanities_languages", "arts_design"], "main": "engineering"}),
    ("fields", {"options": ["engineering", "education"]}),  # with several, the main one is required
    ("fields", {"options": ["engineering", "education"], "main": None}),
    ("fields", {"options": ["engineering", "education"], "main": "arts_design"}),
    ("fields", {"options": ["engineering"], "main": "education"}),
    ("fields", {"main": "engineering"}),
    ("grades", PRIVATE),
    ("grades", ["ro_bac", "9_9.49"]),
    ("grades", {"diploma": PRIVATE}),
    ("grades", {"diploma": PRIVATE, "range": "9_9.49"}),
    ("grades", {"range": "9_9.49"}),
    ("grades", {"diploma": "ro_bac"}),
    ("grades", {"diploma": "ro_bac", "range": PRIVATE}),
    ("grades", {"diploma": "ro_bac", "range": "40_45"}),  # another diploma's range
    ("grades", {"diploma": "ro_bac", "range": 9.25}),
    ("grades", {"diploma": "ro_bac", "range": ["9_9.49"]}),
    ("grades", {"diploma": "other", "range": "9_9.49"}),
    ("languages", PRIVATE),
    ("languages", ["en"]),
    ("languages", {"language": "en", "level": "B2"}),
    ("languages", [{"language": PRIVATE, "level": "B2"}]),
    ("languages", [{"language": "en", "level": PRIVATE}]),
    ("languages", [{"language": "en", "level": "A2"}]),
    ("languages", [{"language": "en"}]),
    ("languages", [{"level": "native"}]),
    ("languages", [{"language": "en", "level": "B2"}, {"language": "en", "level": "native"}]),
    ("languages", [{"language": code, "level": "native"} for code in ("en", "ro", "de", "fr", "hu", "es")]),
]
FULL_INVALID = [
    *_generic_cases(FULL),
    ("place", PRIVATE),
    ("place", ["big_city"]),
    ("place", {"kind": PRIVATE}),
    ("place", {"cities": ["Iasi"]}),
    ("place", {"kind": "big_city", "cities": ["Iasi"]}),
    ("place", {"kind": "no_preference", "cities": ["Iasi"]}),
    ("place", {"kind": "cities", "cities": "Iasi"}),
    ("place", {"kind": "cities", "cities": [PRIVATE]}),
    ("place", {"kind": "cities", "cities": ["Iasi", "Iasi"]}),
    ("work_type", PRIVATE),
    ("industries", ["technology_software", "energy_sustainability", "finance_insurance"]),
    ("industries", ["undecided"]),  # an option of version 1 only
    ("specialization", PRIVATE),
    ("specialization", "psychology"),  # another main field's option
    ("course_interest_1", PRIVATE),
    ("course_interest_1", ["high"]),
    ("course_interest_1", "not_sure"),  # a skipped rating is left out
]


def _case_id(value):
    return value if isinstance(value, str) else json.dumps(value)[:60]


@pytest.mark.parametrize("question_id, answer", QUICK_INVALID, ids=_case_id)
def test_an_invalid_quick_answer_is_refused(student, database, question_id, answer):
    before = database.rows()
    response = student.submit_quick({"priorities": ["cost"], question_id: answer})
    _assert_refused(response, question_id, answer, database, before)


@pytest.mark.parametrize("question_id, answer", FULL_INVALID, ids=_case_id)
def test_an_invalid_full_answer_is_refused(student, database, question_id, answer):
    headers = student.start({"fields": {"options": ["engineering"]}})
    before = database.rows()
    response = student.submit_full(headers, {"combine_fields": ["no"], question_id: answer})
    _assert_refused(response, question_id, answer, database, before)


@pytest.mark.parametrize("length, accepted", [(200, True), (201, False)])
def test_the_text_has_at_most_200_characters(student, database, length, accepted):
    headers = student.start({"fields": {"options": ["other"]}})
    before, text = database.rows(), "ș" * length
    response = student.submit_full(headers, {"interest_text": text})
    if accepted:
        ok(response)
    else:
        _assert_refused(response, "interest_text", text, database, before)


@pytest.mark.parametrize("answer", [12345, ["private words"], {"text": "private words"}], ids=json.dumps)
def test_the_text_must_be_text(student, database, answer):
    headers = student.start({})
    before = database.rows()
    _assert_refused(student.submit_full(headers, {"interest_text": answer}), "interest_text", answer, database, before)


@pytest.mark.parametrize("question_id", ["made_up_question", "fields_of_interest", "class_size", "course_interest_1"])
def test_an_unknown_quick_question_is_refused(student, database, question_id):
    """Also version 1's questions and those of the full quiz."""
    before = database.rows()
    _assert_refused(student.submit_quick({question_id: PRIVATE}), question_id, PRIVATE, database, before)


@pytest.mark.parametrize("question_id, answer", [
    ("made_up_question", PRIVATE), ("eng_work_type", "design_innovation"), ("course_interest_abc", "medium"),
    ("course_interest_", "medium"), ("course_interest_999", "medium"),  # not in the catalog
    ("course_interest_" + "9" * 30, "medium"),
    ("budget", "up_to_5000"), ("subjects", ["mathematics"]),  # the quick quiz's
    ("patient_contact", "moderate"), ("theory_practice", "balanced"), ("interest_text", PRIVATE),  # other main fields
], ids=_case_id)
def test_an_unknown_full_question_is_refused(student, database, question_id, answer):
    """The answers would be valid for the question they belong to."""
    headers = student.start({"fields": {"options": ["engineering"]}})
    before = database.rows()
    _assert_refused(student.submit_full(headers, {question_id: answer}), question_id, answer, database, before)


@pytest.mark.parametrize("question_id, answer", [("specialization", "mechanical"), ("work_setting", "office")])
def test_without_a_main_field_its_questions_are_unknown(student, database, question_id, answer):
    headers = student.start({})
    before = database.rows()
    _assert_refused(student.submit_full(headers, {question_id: answer}), question_id, answer, database, before)


@pytest.mark.parametrize("second", ["medium", "large"], ids=["same-answer", "another-answer"])
def test_the_same_full_question_twice_is_refused(client, student, database, second):
    headers = student.start({})
    before = database.rows()
    answers = [{"question_id": "class_size", "answer": answer} for answer in ("medium", second)]
    response = client.post(SUBMIT_FULL, headers=headers, json={"answers": answers})
    _assert_refused(response, "class_size", ["medium", second], database, before)


@pytest.mark.parametrize("second", ["industry", "public_sector"], ids=["same-answer", "another-answer"])
def test_the_same_quick_question_twice_is_refused(client, database, second):
    before = database.rows()
    answers = [{"question_id": "career_goal", "answer": answer} for answer in ("industry", second)]
    response = client.post(SUBMIT_QUICK, json={"answers": answers, "quiz_version": 2})
    _assert_refused(response, "career_goal", ["industry", second], database, before)


@pytest.mark.parametrize("answers", [
    [{"answer": PRIVATE}], [{"question_id": "budget", "anwser": PRIVATE}], [{"question_id": [PRIVATE], "answer": 1}],
    {"budget": PRIVATE}, PRIVATE,
], ids=["no-question", "no-answer", "question-not-text", "object", "text"])
@pytest.mark.parametrize("path", [SUBMIT_QUICK, SUBMIT_FULL])
def test_a_request_of_the_wrong_shape_does_not_repeat_the_answers(client, student, database, path, answers):
    headers = student.start({})
    before = database.rows()
    response = client.post(path, headers=headers, json={"answers": answers, "quiz_version": 2})
    assert response.status_code == 422
    assert PRIVATE not in response.text
    assert database.rows() == before


def test_a_question_id_that_is_not_valid_text_is_refused(client, database):
    """JSON can hold half a character pair, which cannot be written in a response."""
    body = '{"quiz_version": 2, "answers": [{"question_id": "\\ud800", "answer": "yes"}]}'
    before = database.rows()
    response = client.post(SUBMIT_QUICK, content=body, headers={"Content-Type": "application/json"})
    assert response.status_code == 422, response.text
    assert database.rows() == before


def test_version_1_still_ignores_invalid_answers(client):
    """Regression guard."""
    answers = [{"question_id": "fields_of_interest", "answer": [PRIVATE]}, {"question_id": "made_up", "answer": 1}]
    ok(client.post("/api/submit/initial", json={"answers": answers}))


# --- Valid answers ---

QUICK_VALID = {
    "degree": "bachelor",
    "fields": {"options": ["computing_it", "engineering", "other"], "main": "engineering"},
    "subjects": FOUR_SUBJECTS[:3],
    "activities": ["writing"],
    "career_goal": "industry",
    "study_preference": "mix",
    "grades": {"diploma": "ro_bac", "range": "9_9.49"},
    "budget": "up_to_15000",
    "countries": ["RO", "DE", "CH", "GB"],
    "languages": [{"language": code, "level": "native"} for code in ("en", "ro", "de", "fr", "hu")],
    "priorities": ["cost", "location"],
}
FULL_VALID = {
    "teaching_formats": ["laboratory", "self_paced"],
    "class_size": "small",
    "study_abroad_work": "yes_abroad",
    "specialization": "mechanical",
    "work_type": "design_innovation",
    "industries": ["finance_insurance", "public_services"],
    "combine_fields": ["with_business", "with_technology"],
    "place": {"kind": "cities", "cities": ["Iasi"]},
    "support": ["state_funded", "scholarship", "dorm"],
    "deal_breakers": ["over_budget", "other_country", "entrance_exam", "no_dorm"],
    "citizenship": "swiss",
    "course_interest_1": "high",
}


def test_a_complete_valid_quiz_is_accepted(student):
    headers = student.start(QUICK_VALID)
    ok(student.submit_full(headers, FULL_VALID))


@pytest.mark.parametrize("question_id, answer", [
    ("countries", ["anywhere"]), ("fields", {"options": ["law"]}), ("fields", {"options": ["law"], "main": "law"}),
    ("grades", {"diploma": "other"}), ("grades", {"diploma": "uk_a_levels", "range": "below_ccc"}),
], ids=_case_id)
def test_other_valid_quick_answers(student, question_id, answer):
    student.quick({question_id: answer})


def test_a_course_that_was_not_asked_can_be_rated(student):
    """The best programs may have changed since the questions were fetched."""
    quick = {"fields": {"options": ["engineering"]}}
    asked = [question["id"] for question in student.full_questions(quick)]
    assert "course_interest_2" in asked and "course_interest_3" not in asked
    result = only(student.full(quick, {"course_interest_3": "high"}))
    assert part(result, "courses")["points"] == 10


# --- Skipped answers ---


def _skipped_forms(questions):
    for name, (kind, *_) in questions.items():
        yield name, None
        yield name, []
        if kind in ("choice", "multiple_choice"):
            yield name, "not_sure" if kind == "choice" else ["not_sure"]
        if kind == "fields":
            yield name, {"options": []}
        if kind == "place":
            yield from ((name, {"kind": "cities"}), (name, {"kind": "cities", "cities": []}))
        if kind == "text":
            yield from ((name, ""), (name, " \n\t "))


def _without_profile(body):
    """The snapshot is compared by its content, because its expiry changes every second."""
    rest = {key: value for key, value in body.items() if key not in ("profile_id", "profile_token")}
    return {**rest, "snapshot": body["snapshot"] and results_in(body["snapshot"])}


@pytest.fixture
def scored_program(database):
    """Another program with a value for every part, so an answer that counted would show."""
    add_university(2, program(2, {
        "quiz_field": "computing_it", "subjects": ["history"], "activities": ["writing"], "career_goals": ["industry"],
        "class_size": "small", "teaching_formats": ["self_paced"], "combines": ["with_business"], "dorm": True,
        "scholarship": True, "state_funded": True, "international_placements": True, "city_population": 5000,
        "tuition_eur": {"eu_eea": 1000, "swiss": 1000, "other": 1000}, "living_costs_eur": 1000,
        "published_level": {"ro_bac": "8_8.99"}, "theory_practice": "balanced", "entrance_exam": True,
        "language_level": "B2",
    }))


@pytest.mark.parametrize("question_id, skipped", _skipped_forms(QUICK), ids=_case_id)
def test_a_skipped_quick_answer_is_like_a_missing_one(student, scored_program, question_id, skipped):
    others = {name: answer for name, answer in {"subjects": ["history"], "career_goal": "industry"}.items()
              if name != question_id}
    body = student.quick({**others, question_id: skipped})
    assert _without_profile(body) == _without_profile(student.quick(others))


@pytest.mark.parametrize("question_id, skipped", _skipped_forms(
    {**FULL, "interest_text": ("text",), "course_interest_1": ("choice of a rating",)}), ids=_case_id)
def test_a_skipped_full_answer_is_like_a_missing_one(student, scored_program, question_id, skipped):
    quick = {"subjects": ["history"], "career_goal": "industry"}
    body = student.full(quick, {question_id: skipped})
    assert _without_profile(body) == _without_profile(student.full(quick))
    with SessionLocal() as db:
        assert db.get(StudentProfileDB, body["profile_id"]).quiz_answers == quick  # nothing for the skipped one


# --- Privacy ---


def test_the_text_is_stored_and_never_scored(student):
    quick = {"fields": {"options": ["other"]}, "budget": "up_to_5000"}
    with_text = student.full(quick, {"interest_text": "  I like synthetic beekeeping\n"})
    assert _without_profile(with_text) == _without_profile(student.full(quick))
    with SessionLocal() as db:
        stored = db.get(StudentProfileDB, with_text["profile_id"]).quiz_answers
    assert stored["interest_text"] == "I like synthetic beekeeping"  # trimmed


def test_no_answer_is_logged_or_printed(student, caplog, capfd):
    text = "I like synthetic beekeeping"
    quick = {name: answer for name, answer in QUICK_VALID.items() if name != "fields"}
    full = {name: answer for name, answer in FULL_VALID.items()
            if name not in ("specialization", "work_type", "industries")}
    with caplog.at_level(logging.DEBUG, logger="app"):
        headers = student.start(quick)
        ok(student.submit_full(headers, {**full, "interest_text": text}))
        assert student.submit_full(headers, {"citizenship": PRIVATE}).status_code == 422
        assert student.submit_quick({"grades": {"diploma": "ro_bac", "range": PRIVATE}}).status_code == 422
    written = caplog.text + "".join(capfd.readouterr())
    for secret in (text, PRIVATE, "swiss", "9_9.49", "up_to_15000"):
        assert secret not in written, secret


def test_no_answer_is_sent_to_a_provider(student, monkeypatch):
    """Regression guard: neither quiz calls the LLM."""
    import app.llm.provider as provider

    def refuse(*_args, **_kwargs):
        raise AssertionError("a provider was called")

    monkeypatch.setattr(provider.httpx, "Client", refuse)
    monkeypatch.setattr(provider.httpx, "AsyncClient", refuse)
    assert only(student.full(QUICK_VALID, {"citizenship": "swiss"}))

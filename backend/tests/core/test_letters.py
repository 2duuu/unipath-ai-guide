"""The motivation letter of an application: saving, copying, deleting and its history (APPLY-4 part 2).

Contract: "Data", "API" and "History" in docs/decisions/0033-motivation-letter.md, on top of 0021 and 0028.
Everything goes through the HTTP API. All texts are synthetic. The interview and `ai_draft` rows: tests/llm/test_letter_interview.py.
Older databases: test_application_tables.py. Failures of the database: test_internal_errors.py.
"""
import logging
import re
import sqlite3
from contextlib import closing
from datetime import datetime, timedelta

import pytest

from tests.core.test_applications import (  # noqa: F401
    APPLICATIONS, CONTROL, NOT_INCLUDED, NOT_TEXT, SECRET, SHORT, _assert_now, _result, site,
)

TRAINING, LETTERS = "/api/training", "/api/training/letters"
TOPICS = {
    "opening": ["moment", "interest", "done", "remember"],
    "field": ["part", "noticed", "tried", "question"],
    "experiences": ["what", "amount", "hard", "learned"],
    "program": ["found", "matters", "fits", "first"],
    "next": ["learn", "after", "bring", "last"],
}
SECTIONS = list(TOPICS)
DETAILS = {
    "language": "ro", "greeting": "Stimată comisie,", "closing": "Cu respect,", "name": "Ștefania Synthetic", "email": "synthetic@example.com",
    "phone": "+40 700 000 000", "program": "Synthetic Physics", "university": "Synthetic University", "min": 300, "max": 500, "unit": "words",
}
NO_DETAILS = {
    "language": "en", **dict.fromkeys(("greeting", "closing", "name", "email", "phone", "program", "university"), ""),
    "min": None, "max": None, "unit": "words",
}
ROW = {"id", "section", "kind", "text", "answers", "draft", "copied_from", "started_at", "updated_at"}
every_section = pytest.mark.parametrize("section", SECTIONS)


def _answer(about, answer="Synthetic answer", question="Synthetic question?"):
    return {"about": about, "question": question, "answer": answer}


def _content(section, text="Synthetic text", draft=None, answers=None):
    return {"answers": [_answer(TOPICS[section][0])] if answers is None else answers, "text": text, "draft": draft}


def _put(student, application, part, content, revision=None):
    return student.send("PUT", f"{LETTERS}/{application['id']}/{part}", {"content": content, "revision": revision})


def _save(student, application, part, content, revision=None):
    response = _put(student, application, part, content, revision)
    assert response.status_code == 200, response.text
    return response.json()


def _training(student):
    response = student.send("GET", TRAINING)
    assert response.status_code == 200, response.text
    assert set(response.json()) == {"can_edit", "cv", "rephrase", "letters", "recommendations"}
    return response.json()


def _letter(student, application):
    return _training(student)["letters"].get(str(application["id"]))


def _started(student):
    response = student.send("GET", APPLICATIONS)
    assert response.status_code == 200, response.text
    return response.json()["letters"]


def _copy(student, target, source):
    return student.send("POST", f"{LETTERS}/{target['id']}/copy", {"from": source["id"]})


def _history(student, application):
    response = student.send("GET", f"{LETTERS}/{application['id']}/history")
    assert response.status_code == 200, response.text
    assert set(response.json()) == {"history"}
    rows = response.json()["history"]
    for row in rows:
        assert set(row) == ROW
        assert row["started_at"].endswith("Z") and row["updated_at"].endswith("Z")
        assert row["started_at"] <= row["updated_at"]
    assert len({row["id"] for row in rows}) == len(rows)
    return rows


def _texts(student, application):
    return [row["text"] for row in _history(student, application)]


class Letter:
    """One letter, which knows the revisions of its parts."""

    def __init__(self, student, application=None):
        self.student, self.application = student, application or student.apply()
        self.revisions = {}

    def save(self, part, content):
        saved = _save(self.student, self.application, part, content, self.revisions.get(part))
        self.revisions[part] = saved["revision"]
        return saved

    def write(self, text, section="field", draft=None, answers=()):
        return self.save(section, _content(section, text, draft, list(answers)))

    def rows(self):
        return _history(self.student, self.application)

    def texts(self):
        return [row["text"] for row in self.rows()]


def _pass_time(site, minutes):
    """Moves every moment in the database back, as if this time had passed since."""
    moment = re.compile(r"\d{4}-\d\d-\d\d([T ])\d\d:\d\d:\d\d(\.\d+)?(Z|\+00:00)?")
    with closing(sqlite3.connect(site.database.path)) as connection:
        tables = [name for (name,) in connection.execute("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")]
        for table in tables:
            for _, column, *_ in connection.execute(f'PRAGMA table_info("{table}")').fetchall():
                for rowid, value in connection.execute(f'SELECT rowid, "{column}" FROM "{table}"').fetchall():
                    found = moment.fullmatch(value) if isinstance(value, str) else None
                    if found:
                        zone = found[3] or ""
                        earlier = datetime.fromisoformat(value.removesuffix(zone)) - timedelta(minutes=minutes)
                        connection.execute(f'UPDATE "{table}" SET "{column}" = ? WHERE rowid = ?', (earlier.isoformat(found[1]) + zone, rowid))
        connection.commit()


# --- Saving and reading ---


def test_an_account_without_a_letter(site):
    application = site.owner.apply()
    assert _training(site.owner) == {"can_edit": True, "cv": {}, "rephrase": False, "letters": {}, "recommendations": {}}
    assert _started(site.owner) == []
    assert _history(site.owner, application) == []


@pytest.mark.parametrize("part", [*SECTIONS, "details"])
def test_a_part_is_saved_on_its_own(site, part):
    application = site.owner.apply()
    content = DETAILS if part == "details" else {
        "answers": [_answer(about, answer="" if index == 1 else "First\nSecond") for index, about in enumerate(TOPICS[part][::-1])],
        "text": "  First line\n\nȘtefania și Łukasz ", "draft": "A draft\nin two lines",
    }
    saved = _save(site.owner, application, part, content)
    assert set(saved) == {"content", "revision", "saved_at"}
    assert saved["content"] == content, "as typed"
    assert isinstance(saved["revision"], str) and saved["revision"]
    assert saved["saved_at"].endswith("Z")
    _assert_now(saved["saved_at"])
    assert _training(site.owner)["letters"] == {str(application["id"]): {part: saved}}


def test_each_application_has_its_own_letter(site):
    first, second, without = site.owner.apply(), site.owner.apply(program_id=site.programs[0]), site.owner.apply()
    overview = site.owner.overview()
    late = _save(site.owner, second, "field", _content("field", "Second"))
    letter = {part: _save(site.owner, first, part, content) for part, content in {"field": _content("field"), "details": NO_DETAILS}.items()}
    assert _training(site.owner)["letters"] == {str(first["id"]): letter, str(second["id"]): {"field": late}}
    assert _started(site.owner) == [first["id"], second["id"]], "by ID, and without the one that has no letter"
    assert _started(site.other) == [] and _training(site.other)["letters"] == {}
    assert site.owner.overview() == overview
    assert _training(site.owner)["cv"] == {}
    assert _letter(site.owner, without) is None


def test_a_letter_counts_as_started_with_any_saved_part(site):
    application = site.owner.apply()
    _save(site.owner, application, "details", NO_DETAILS)
    assert _started(site.owner) == [application["id"]]


def test_a_save_needs_the_known_revision(site):
    application, another = site.owner.apply(), site.owner.apply()
    elsewhere = _save(site.owner, another, "field", _content("field", "Elsewhere"))["revision"]
    first = _save(site.owner, application, "field", _content("field", "First"))
    second = _save(site.owner, application, "field", _content("field", "Second"), first["revision"])
    assert second["revision"] != first["revision"]
    before, rows = _training(site.owner), _history(site.owner, application)
    for revision in (None, first["revision"], elsewhere, "", "unknown"):
        assert _put(site.owner, application, "field", _content("field", "Third"), revision).status_code == 409
        # The same content again is no conflict: the answer to the first try may have got lost.
        assert _save(site.owner, application, "field", second["content"], revision) == second
    assert _put(site.owner, application, "next", _content("next"), second["revision"]).status_code == 409, "it was never saved"
    assert (_training(site.owner), _history(site.owner, application)) == (before, rows)


# --- What a part may have ---


def _assert_refused(site, part, *contents):
    letter = Letter(site.owner)
    letter.save(part, DETAILS if part == "details" else _content(part))
    before, rows = _training(site.owner), letter.rows()
    for content in contents:
        response = _put(site.owner, letter.application, part, content, letter.revisions[part])
        assert response.status_code == 422, (ascii(content)[:200], response.text)
        assert SECRET not in response.text
    assert (_training(site.owner), letter.rows()) == (before, rows)


@every_section
def test_a_section_takes_its_own_topics_once(site, section):
    others = {about for other in SECTIONS for about in TOPICS[other]} - set(TOPICS[section])
    first = TOPICS[section][0]
    _assert_refused(
        site, section,
        *(_content(section, answers=[_answer(about)]) for about in (*sorted(others), "", first.upper(), SECRET, *NOT_TEXT)),
        _content(section, answers=[_answer(first), _answer(first, "Another")]),
        _content(section, answers=[_answer(about) for about in (*TOPICS[section], first)]),
    )


def test_the_longest_texts_of_a_section(site):
    longest = {"answers": [_answer("part", "ș" * 500, "ș" * 300)], "text": "ș" * 5000, "draft": "ș" * 1200}
    assert _save(site.owner, site.owner.apply(), "field", longest)["content"] == longest
    windows = _save(site.owner, site.owner.apply(), "field", {**longest, "text": "\r\n" * 5000})
    assert windows["content"]["text"] == "\n" * 5000


def test_other_values_in_a_section_are_refused(site):
    content = _content("field", draft="Synthetic draft")
    answer = content["answers"][0]

    def long(limit):
        return SECRET + "x" * (limit + 1 - len(SECRET))

    _assert_refused(
        site, "field",
        *({key: value for key, value in content.items() if key != name} for name in content),
        *({**content, extra: SECRET} for extra in ("section", "title", "kind", "synthetic")),
        *({**content, "text": value} for value in (long(5000), f"{SECRET}\ud800", *CONTROL, *NOT_TEXT)),
        *({**content, "draft": value} for value in (long(1200), f"{SECRET}\ud800", *CONTROL, *NOT_TEXT[1:])),
        *({**content, "answers": value} for value in (None, SECRET, answer, [SECRET], [None])),
        *({**content, "answers": [{key: value for key, value in answer.items() if key != name}]} for name in answer),
        {**content, "answers": [{**answer, "synthetic": SECRET}]},
        *({**content, "answers": [{**answer, "question": value}]} for value in (long(300), f"{SECRET}\nx", *CONTROL, *NOT_TEXT)),
        *({**content, "answers": [{**answer, "answer": value}]} for value in (long(500), f"{SECRET}\ud800", *CONTROL, *NOT_TEXT)),
        None, SECRET, [], {}, [content], DETAILS,
    )


@pytest.mark.parametrize("changes", [
    NO_DETAILS, {"language": "en"}, {"min": None}, {"max": None}, {"min": 500, "max": 300}, {"min": 1, "max": 20_000}, {"unit": "characters"},
    {**{name: "ș" * 200 for name in ("greeting", "closing", "name", "email", "program", "university")}, "phone": "0" * 40},
], **SHORT)
def test_what_the_details_may_have(site, changes):
    content = {**DETAILS, **changes}
    assert _save(site.owner, site.owner.apply(), "details", content)["content"] == content


def test_other_details_are_refused(site):
    texts = {"greeting": 200, "closing": 200, "name": 200, "email": 200, "phone": 40, "program": 200, "university": 200}
    _assert_refused(
        site, "details",
        *({key: value for key, value in DETAILS.items() if key != name} for name in DETAILS),
        *({**DETAILS, extra: SECRET} for extra in ("birth_date", "address", "photo", "text", "synthetic")),
        *({**DETAILS, name: value} for name, limit in texts.items() for value in (SECRET + "x" * (limit + 1 - len(SECRET)), f"{SECRET}\nx", CONTROL[0], None, 5)),
        *({**DETAILS, "language": value} for value in ("", "fr", "EN", SECRET, None)),
        *({**DETAILS, "unit": value} for value in ("", "letters", "Words", SECRET, None)),
        *({**DETAILS, name: value} for name in ("min", "max") for value in (0, -1, 20_001, 1.5, True, "300", "", SECRET, [300])),
        None, SECRET, [], {}, [DETAILS], _content("field"),
    )


def test_a_save_has_a_content_and_a_revision_and_nothing_else(site):
    application = site.owner.apply()
    content = _content("field", SECRET)
    for body in ({}, {"content": content}, {"revision": None}, {"content": content, "revision": 1}, {"content": content, "revision": None, "kind": SECRET}, [], SECRET):
        response = site.owner.send("PUT", f"{LETTERS}/{application['id']}/field", body)
        assert response.status_code == 422, response.text
        assert SECRET not in response.text
    assert _letter(site.owner, application) is None


# --- Who may do what ---


def _every_request(application, source, revision=None):
    """Each request about a letter, valid for the owner of both applications."""
    url = f"{LETTERS}/{application['id']}"
    return [
        ("PUT", f"{url}/field", {"content": _content("field", SECRET), "revision": revision}), ("POST", f"{url}/copy", {"from": source["id"]}),
        ("GET", f"{url}/history", None), ("DELETE", f"{url}/history", None), ("DELETE", url, None),
    ]


def test_every_request_needs_a_signed_in_account(site):
    source, target = Letter(site.owner), site.owner.apply()
    source.write("Synthetic")
    before = _training(site.owner)
    for request in _every_request(target, source.application):
        response = site.owner.send(*request, {})
        assert response.status_code == 401, request
        assert SECRET not in response.text
    assert _training(site.owner) == before


def test_the_letter_of_another_account_is_not_found_like_a_missing_one(site):
    theirs, mine = Letter(site.other), Letter(site.owner)
    theirs.write("Theirs")
    mine.write("Mine")
    before = _training(site.other), theirs.rows()
    missing = {"id": theirs.application["id"] + 1000}
    for hidden in (theirs.application, missing):
        answers = [site.owner.send(*request) for request in _every_request(hidden, mine.application, theirs.revisions["field"])]
        answers.append(_copy(site.owner, site.owner.apply(), hidden))
        assert [_result(answer) for answer in answers] == [_result(answers[0])] * len(answers), "nothing tells the two apart"
        assert answers[0].status_code == 404
    assert (_training(site.other), theirs.rows()) == before


@pytest.mark.parametrize("part", ["letter", "Field", "contact", "motivation", "text", SECRET])
def test_an_unknown_part_is_not_found(site, part):
    application = site.owner.apply()
    response = _put(site.owner, application, part, _content("field"))
    assert response.status_code == 404
    assert SECRET not in response.text
    assert _letter(site.owner, application) is None


@pytest.mark.parametrize("package, included", [
    (None, False), ("free", False), ("decision_clarity", False), ("application_prep", True), ("guided_support", True),
])
def test_the_package_decides_who_can_write_but_reading_and_deleting_always_work(site, package, included):
    letter, target = Letter(site.owner), site.owner.apply()
    letter.write("Synthetic")
    before, rows = _training(site.owner)["letters"], letter.rows()
    site.owner.set_package(package)
    assert _training(site.owner) == {"can_edit": included, "cv": {}, "rephrase": False, "letters": before, "recommendations": {}}
    assert letter.rows() == rows
    assert _started(site.owner) == [letter.application["id"]]
    answers = [_put(site.owner, letter.application, "field", _content("field", "New"), letter.revisions["field"]), _copy(site.owner, target, letter.application)]
    if included:
        assert [answer.status_code for answer in answers] == [200, 201]
    else:
        assert [_result(answer) for answer in answers] == [(403, NOT_INCLUDED)] * 2
        assert _training(site.owner)["letters"] == before
    url = f"{LETTERS}/{letter.application['id']}"
    assert _result(site.owner.send("DELETE", f"{url}/history")) == (200, {"deleted": True})
    assert _result(site.owner.send("DELETE", url)) == (200, {"deleted": True})
    assert _letter(site.owner, letter.application) is None


# --- Deleting ---


def test_deleting_a_letter_deletes_its_history_and_nothing_else(site):
    letter, another, theirs = Letter(site.owner), Letter(site.owner), Letter(site.other)
    for each in (letter, another, theirs):
        each.write(SECRET if each is letter else "Kept")
    letter.save("details", {**DETAILS, "name": SECRET})
    kept = _letter(site.owner, another.application), another.rows()
    applications = site.owner.applications()
    for _ in range(2):  # also when there is nothing
        assert _result(site.owner.send("DELETE", f"{LETTERS}/{letter.application['id']}")) == (200, {"deleted": True})
        assert _training(site.owner)["letters"] == {str(another.application["id"]): kept[0]}
        assert letter.rows() == []
    assert SECRET not in str(site.database.rows())
    assert another.rows() == kept[1]
    assert theirs.texts() == ["Kept"]
    assert site.owner.applications() == applications
    assert _put(site.owner, letter.application, "field", _content("field"), letter.revisions["field"]).status_code == 409, "an old tab does not bring it back"


def test_deleting_an_application_deletes_its_letter_and_history(site):
    letter, another = Letter(site.owner), Letter(site.owner)
    letter.write(SECRET)
    another.write("Kept")
    assert _result(site.owner.send("DELETE", f"{APPLICATIONS}/{letter.application['id']}")) == (200, {"deleted": True})
    assert set(_training(site.owner)["letters"]) == {str(another.application["id"])}
    assert _started(site.owner) == [another.application["id"]]
    assert SECRET not in str(site.database.rows())
    assert another.texts() == ["Kept"]
    assert _put(site.owner, letter.application, "field", _content("field"), letter.revisions["field"]).status_code == 404


def test_deleting_the_history_keeps_the_letter_and_starts_a_new_one(site):
    letter, another = Letter(site.owner), Letter(site.owner)
    for each in (letter, another):
        each.write("First")
    before = _training(site.owner)["letters"]
    for _ in range(2):
        assert _result(site.owner.send("DELETE", f"{LETTERS}/{letter.application['id']}/history")) == (200, {"deleted": True})
        assert letter.rows() == []
    assert _training(site.owner)["letters"] == before
    assert another.texts() == ["First"]
    letter.write("Second")
    assert letter.texts() == ["Second"]


def test_deleting_the_cv_keeps_the_letters(site):
    letter = Letter(site.owner)
    letter.write("Synthetic")
    before = _training(site.owner)["letters"]
    assert site.owner.send("DELETE", f"{TRAINING}/cv").status_code == 200
    assert _training(site.owner)["letters"] == before


# --- Copying ---


def _full_letter(student):
    letter = Letter(student, student.apply(program_name="Synthetic Chemistry", university_name="Example Academy"))
    for section in SECTIONS:
        letter.save(section, _content(section, f"Text of {section}", draft="Synthetic draft" if section == "field" else None))
    letter.save("details", DETAILS)
    return letter


def test_a_copy_has_all_but_why_this_program(site):
    source, target = _full_letter(site.owner), site.owner.apply()
    before, rows = _letter(site.owner, source.application), source.rows()
    response = _copy(site.owner, target, source.application)
    assert response.status_code == 201, response.text
    assert set(response.json()) == {"letter"}
    copied = response.json()["letter"]
    assert set(copied) == {"opening", "field", "experiences", "next", "details"}
    for section in set(copied) - {"details"}:
        assert copied[section]["content"] == before[section]["content"]
        assert copied[section]["revision"] != before[section]["revision"]
    taken = {name: DETAILS[name] for name in ("language", "name", "email", "phone", "closing")}
    assert copied["details"]["content"] == {**NO_DETAILS, **taken}
    assert _letter(site.owner, target) == copied
    assert (_letter(site.owner, source.application), source.rows()) == (before, rows), "the other letter stays as it was"

    history = _history(site.owner, target)
    assert sorted(row["section"] for row in history) == sorted(["opening", "field", "experiences", "next"])
    for row in history:
        assert (row["kind"], row["copied_from"]) == ("copied", "Synthetic Chemistry, Example Academy")
        assert {name: row[name] for name in ("answers", "text", "draft")} == before[row["section"]]["content"]
    # A change is a version of its own, so that it stays visible what was copied.
    _save(site.owner, target, "field", _content("field", "Changed"), copied["field"]["revision"])
    assert [(row["kind"], row["text"]) for row in _history(site.owner, target) if row["section"] == "field"] == [("copied", "Text of field"), ("version", "Changed")]


def test_a_copy_keeps_the_details_that_the_new_letter_has(site):
    source, target = _full_letter(site.owner), Letter(site.owner)
    mine = target.save("details", {**NO_DETAILS, "greeting": "Dear reader,"})
    assert _copy(site.owner, target.application, source.application).json()["letter"]["details"] == mine


def test_a_copy_takes_only_what_there_is_and_replaces_a_blank_section(site):
    source, target = Letter(site.owner), Letter(site.owner)
    source.save("field", _content("field", " ", answers=[_answer("part")]))
    target.save("field", _content("field", " \n ", answers=[]))
    letter = _copy(site.owner, target.application, source.application).json()["letter"]
    assert letter["field"]["content"] == _content("field", " ", answers=[_answer("part")])
    assert letter["field"]["revision"] != target.revisions["field"]
    assert not {"opening", "experiences", "program", "next"} & set(letter)


@pytest.mark.parametrize("own", [("field", "Mine", []), ("program", "Mine", []), ("next", "", [_answer("learn")])], ids=["a-text", "why-this-program", "an-answer"])
def test_a_copy_never_replaces_something_written(site, own):
    source, target = _full_letter(site.owner), Letter(site.owner)
    section, text, answers = own
    target.save(section, _content(section, text, answers=answers))
    before, rows = _training(site.owner), target.rows()
    assert _copy(site.owner, target.application, source.application).status_code == 409
    assert (_training(site.owner), target.rows()) == (before, rows)


def test_nothing_to_copy(site):
    source, target = Letter(site.owner), site.owner.apply()
    assert _copy(site.owner, target, source.application).status_code == 409, "no letter"
    source.write(" ")
    source.write("Only for this program", "program")
    source.save("details", DETAILS)
    assert _copy(site.owner, target, source.application).status_code == 409
    assert _letter(site.owner, target) is None


def test_a_copy_needs_another_letter(site):
    letter, target = Letter(site.owner), site.owner.apply()
    letter.write("Synthetic")
    assert _copy(site.owner, letter.application, letter.application).status_code == 422
    source = letter.application["id"]
    for body in ({}, {"from": None}, {"from": SECRET}, {"from": [source]}, {"from": source, "synthetic": SECRET}, [], SECRET):
        response = site.owner.send("POST", f"{LETTERS}/{target['id']}/copy", body)
        assert response.status_code == 422, response.text
        assert SECRET not in response.text
    assert _letter(site.owner, target) is None


# --- The history ---


def test_a_version_has_what_was_saved(site):
    letter = Letter(site.owner)
    content = _content("field", "First\nSecond", draft="Synthetic draft")
    letter.save("field", content)
    [row] = letter.rows()
    assert row == {**row, "section": "field", "kind": "version", **content, "copied_from": None}
    _assert_now(row["started_at"])
    _assert_now(row["updated_at"])


def test_what_adds_nothing_to_the_history(site):
    letter = Letter(site.owner)
    letter.save("details", DETAILS)
    letter.write("  \n ")
    assert letter.rows() == [], "a blank section that was never written"
    letter.write("Written")
    rows = letter.rows()
    letter.write("Written")
    letter.save("details", NO_DETAILS)
    assert letter.rows() == rows


def test_saves_within_10_minutes_are_one_version_for_each_section(site):
    letter = Letter(site.owner)
    letter.write("Fir")
    letter.write("Beginning", "opening")
    [first, opening] = letter.rows()
    _pass_time(site, 9)
    letter.write("First version", answers=[_answer("part")])
    [changed, other] = letter.rows()
    assert (changed["id"], changed["text"], changed["answers"]) == (first["id"], "First version", [_answer("part")])
    assert changed["updated_at"] > changed["started_at"]
    assert (other["id"], other["text"]) == (opening["id"], "Beginning")
    # It counts when the version started, not when it was last changed.
    _pass_time(site, 2)
    letter.write("Second version")
    assert letter.texts() == ["First version", "Beginning", "Second version"]
    letter.write("Second version, longer")
    assert letter.texts() == ["First version", "Beginning", "Second version, longer"]


def test_a_text_that_was_emptied_stays_in_the_history(site):
    letter = Letter(site.owner)
    letter.write("Long text")
    letter.write(" ")
    assert [text.strip() for text in letter.texts()] == ["Long text", ""]


def test_answers_that_were_emptied_stay_in_the_history(site):
    """"Start the questions again" promises that the writing history keeps them."""
    letter = Letter(site.owner)
    answers = [_answer("part"), _answer("noticed")]
    letter.write("", answers=answers)
    letter.write("", answers=[])
    assert answers in [row["answers"] for row in letter.rows()]


def test_what_stood_there_before_a_draft_stays_in_the_history(site):
    letter = Letter(site.owner)
    letter.write("My own text")
    letter.write("Draft one", draft="Draft one")
    letter.write("Draft one, changed", draft="Draft one")
    letter.write("Draft two", draft="Draft two")
    assert [(row["text"], row["draft"]) for row in letter.rows()] == [("My own text", None), ("Draft one, changed", "Draft one"), ("Draft two", "Draft two")]


def test_the_history_keeps_the_last_300_rows_of_a_letter(site):
    letter, another = Letter(site.owner), Letter(site.owner)
    another.write("Kept")
    for number in range(303):  # another draft each time, so each is a row
        letter.write(f"Text {number}", SECTIONS[number % 2], draft=f"Draft {number}")
    assert letter.texts() == [f"Text {number}" for number in range(3, 303)]
    assert another.texts() == ["Kept"]


# --- Privacy ---


def test_answers_are_not_cached(site):
    letter, target = Letter(site.owner), site.owner.apply()
    letter.write("Synthetic")
    requests = _every_request(target, letter.application)
    answers = [site.owner.send("GET", TRAINING), *(site.owner.send(*request) for request in requests[1:]), site.owner.send(*requests[0])]
    answers += [
        _put(site.owner, letter.application, "field", _content("field"), "unknown"), _put(site.owner, target, "synthetic", {}),
        _copy(site.owner, letter.application, target),
    ]
    site.owner.set_package("free")
    answers.append(_put(site.owner, letter.application, "field", _content("field")))
    assert [answer.status_code for answer in answers] == [200, 201, 200, 200, 200, 200, 409, 404, 409, 403]
    assert [answer.headers.get("Cache-Control") for answer in answers] == ["no-store"] * len(answers)


def test_what_the_student_wrote_is_never_in_errors_or_logs(site, caplog, capfd):
    caplog.set_level(logging.DEBUG)
    letter, target = Letter(site.owner, site.owner.apply(program_name=SECRET, university_name=SECRET)), site.owner.apply()
    caplog.clear()
    capfd.readouterr()
    content = _content("field", SECRET, SECRET, [_answer("part", SECRET, SECRET)])
    letter.save("field", content)
    letter.save("details", {**DETAILS, "name": SECRET})
    assert _copy(site.owner, target, letter.application).status_code == 201
    assert SECRET in str(letter.rows())
    url = f"{LETTERS}/{letter.application['id']}/field"
    refused = [
        _put(site.owner, letter.application, "field", {**content, "text": f"{SECRET} 2"}, "unknown"),
        _put(site.owner, letter.application, "field", {**content, "photo": SECRET}),
        _put(site.owner, letter.application, "details", {**DETAILS, "phone": SECRET + "x" * 40}),
        _copy(site.owner, target, letter.application),
        site.client.put(url, content=f'{{"content": "{SECRET}', headers={"Content-Type": "application/json", **site.owner.headers}),
    ]
    assert [answer.status_code for answer in refused] == [409, 422, 422, 409, 422]
    assert [answer.text for answer in refused if SECRET in answer.text] == []
    assert site.owner.send("DELETE", f"{LETTERS}/{letter.application['id']}").status_code == 200
    assert set(site.app.held) == {0}, "a connection was still held as a response ended"
    logged = " ".join(f"{record.getMessage()} {vars(record)}" for record in caplog.records) + "".join(capfd.readouterr())
    assert [value for value in (SECRET, "synthetic_owner", "eyJ") if value in logged] == []

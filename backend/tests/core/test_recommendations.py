"""The help with the recommendation letter of an application: saving, reading and deleting (APPLY-4 part 3).

Contract: "Data" and "API" in docs/decisions/0034-recommendation-letter.md, on top of 0021, 0028 and 0033.
Everything goes through the HTTP API. All texts are synthetic. Older databases: test_application_tables.py. Failures of the
database: test_internal_errors.py.
"""
import logging

import pytest

from tests.core.test_applications import (  # noqa: F401
    APPLICATIONS, CONTROL, NOT_INCLUDED, NOT_TEXT, SECRET, _assert_now, _result, site,
)

TRAINING, RECOMMENDATIONS = "/api/training", "/api/training/recommendations"
CONTENT = {
    "teacher": {"way": "draft", "language": "en", "name": "Prof. Ștefan Synthetic", "subject": " Physics ", "know": "I built a radio.\n\nWith Łukasz."},
    "facts": {
        "name": "Ana Synthetic", "email": "synthetic@example.com", "program": "Synthetic Physics", "university": "Synthetic University",
        "needed_by": "1 March, or earlier", "send": "By e-mail", "work": "First\nSecond", "achievements": "A prize", "plans": "To build", "mention": "Știință",
    },
    "request": {"text": "  Dear teacher,\n\nthank you. "},
    "draft": {
        "language": "ro", "name": "Ana Synthetic", "position": " Physics teacher", "greeting": "Dear committee,", "knows": "Since 2024.\n\nIn class.",
        "example": "Ana built a radio.", "strengths": "She asks.", "fit": "Știință", "closing": "Kind regards,",
    },
}
EMPTY = {
    "teacher": {"way": "teacher", "language": "ro", "name": "", "subject": "", "know": ""},
    "facts": dict.fromkeys(CONTENT["facts"], ""),
    "request": {"text": ""},
    "draft": {**dict.fromkeys(CONTENT["draft"], ""), "language": "en"},
}
PARTS = list(CONTENT)
LINES = [("teacher", "name"), ("teacher", "subject"), *(("facts", name) for name in ("name", "email", "program", "university", "needed_by", "send"))]
LINES += [("draft", name) for name in ("name", "position", "greeting", "closing")]
LONG = [("teacher", "know", 1000), *(("facts", name, 1000) for name in ("work", "achievements", "plans", "mention")), ("request", "text", 3000)]
LONG += [("draft", name, 2000) for name in ("knows", "example", "strengths", "fit")]
every_part = pytest.mark.parametrize("part", PARTS)
LETTER_FIELD = {"answers": [], "text": "Synthetic letter", "draft": None}


def _url(application, part=""):
    return f"{RECOMMENDATIONS}/{application['id']}{part and f'/{part}'}"


def _put(student, application, part, content, revision=None):
    return student.send("PUT", _url(application, part), {"content": content, "revision": revision})


def _save(student, application, part, content=None, revision=None):
    response = _put(student, application, part, CONTENT[part] if content is None else content, revision)
    assert response.status_code == 200, response.text
    return response.json()


def _training(student):
    response = student.send("GET", TRAINING)
    assert response.status_code == 200, response.text
    assert set(response.json()) == {"can_edit", "cv", "rephrase", "letters", "recommendations"}
    return response.json()


def _saved(student):
    return _training(student)["recommendations"]


def _started(student):
    response = student.send("GET", APPLICATIONS)
    assert response.status_code == 200, response.text
    return response.json()["recommendations"]


def _write_letter(student, application):
    response = student.send("PUT", f"{TRAINING}/letters/{application['id']}/field", {"content": LETTER_FIELD, "revision": None})
    assert response.status_code == 200, response.text


# --- Saving and reading ---


def test_an_account_without_a_request(site):
    site.owner.apply()
    assert _training(site.owner) == {"can_edit": True, "cv": {}, "rephrase": False, "letters": {}, "recommendations": {}}
    assert _started(site.owner) == []


@every_part
def test_a_part_is_saved_on_its_own(site, part):
    application = site.owner.apply()
    saved = _save(site.owner, application, part)
    assert set(saved) == {"content", "revision", "saved_at"}
    assert saved["content"] == CONTENT[part], "as typed"
    assert isinstance(saved["revision"], str) and saved["revision"]
    assert saved["saved_at"].endswith("Z")
    _assert_now(saved["saved_at"])
    assert _saved(site.owner) == {str(application["id"]): {part: saved}}


@every_part
def test_an_empty_part_is_saved_too_and_counts_as_saved(site, part):
    application = site.owner.apply()
    assert _save(site.owner, application, part, EMPTY[part])["content"] == EMPTY[part]
    assert _started(site.owner) == [application["id"]]


def test_each_application_has_its_own_request(site):
    first, second, without = site.owner.apply(), site.owner.apply(program_id=site.programs[0]), site.owner.apply()
    overview = site.owner.overview()
    late = _save(site.owner, second, "request")
    request = {part: _save(site.owner, first, part) for part in PARTS}
    assert _saved(site.owner) == {str(first["id"]): request, str(second["id"]): {"request": late}}
    assert _started(site.owner) == [first["id"], second["id"]], "by ID, and without the one that has nothing"
    assert str(without["id"]) not in _saved(site.owner)
    assert _started(site.other) == [] and _saved(site.other) == {}
    assert site.owner.overview() == overview
    training = _training(site.owner)
    assert (training["cv"], training["letters"]) == ({}, {})


def test_a_save_needs_the_known_revision(site):
    application, another = site.owner.apply(), site.owner.apply()
    elsewhere = _save(site.owner, another, "request")["revision"]
    first = _save(site.owner, application, "request", {"text": "First"})
    second = _save(site.owner, application, "request", {"text": "Second"}, first["revision"])
    assert second["revision"] != first["revision"]
    before = _training(site.owner)
    for revision in (None, first["revision"], elsewhere, "", "unknown"):
        assert _put(site.owner, application, "request", {"text": "Third"}, revision).status_code == 409
        # The same content again is no conflict: the answer to the first try may have got lost.
        assert _save(site.owner, application, "request", second["content"], revision) == second
    assert _put(site.owner, application, "facts", CONTENT["facts"], second["revision"]).status_code == 409, "it was never saved"
    assert _training(site.owner) == before


# --- What a part may have ---


@pytest.mark.parametrize("part, field, limit", [*((part, field, 200) for part, field in LINES), *LONG])
def test_a_text_has_its_longest_length_and_no_control_characters(site, part, field, limit):
    application = site.owner.apply()
    longest = {**CONTENT[part], field: "ș" * limit}
    saved = _save(site.owner, application, part, longest)
    assert saved["content"] == longest
    refused = [SECRET + "x" * (limit + 1 - len(SECRET)), f"{SECRET}\ud800", *CONTROL, *NOT_TEXT]
    if (part, field) in LINES:
        refused.append(f"{SECRET}\nx")
    else:
        lines = {**longest, field: "\n" * limit}
        saved = _save(site.owner, application, part, lines, saved["revision"])
        assert saved["content"] == lines
    before = _training(site.owner)
    for value in refused:
        response = _put(site.owner, application, part, {**CONTENT[part], field: value}, saved["revision"])
        assert response.status_code == 422, (ascii(value)[:80], response.text)
        assert SECRET not in response.text
    assert _training(site.owner) == before


@pytest.mark.parametrize("part", ["teacher", "draft"])
@pytest.mark.parametrize("language", ["ro", "en"])
def test_the_languages_for_the_teacher_and_of_the_draft(site, part, language):
    content = {**CONTENT[part], "language": language}
    assert _save(site.owner, site.owner.apply(), part, content)["content"] == content


def test_changing_who_writes_the_letter_keeps_every_other_part(site):
    application = site.owner.apply()
    request = {part: _save(site.owner, application, part) for part in PARTS}
    for way in ("teacher", "draft"):
        content = {**CONTENT["teacher"], "way": way}
        request["teacher"] = _save(site.owner, application, "teacher", content, request["teacher"]["revision"])
        assert request["teacher"]["content"] == content
        assert _saved(site.owner) == {str(application["id"]): request}


@every_part
def test_every_field_must_be_there_and_no_other(site, part):
    application, content = site.owner.apply(), CONTENT[part]
    refused = [
        *({key: value for key, value in content.items() if key != name} for name in content),
        *({**content, extra: SECRET} for extra in ("phone", "address", "status", "synthetic")),
        *(CONTENT[other] for other in PARTS if other != part),
        None, SECRET, [], {}, [content],
    ]
    if "language" in content:
        refused += [{**content, "language": value} for value in ("", "fr", "RO", SECRET, None, 5)]
        refused.append({**content, "email": SECRET})  # never an address of the teacher
    if part == "teacher":
        refused += [{**content, "way": value} for value in ("", "student", "Draft", SECRET, None, 5, True, ["draft"])]
    if part == "draft":
        refused += [{**content, extra: SECRET} for extra in ("way", "signature", "text")]
    for value in refused:
        response = _put(site.owner, application, part, value)
        assert response.status_code == 422, (ascii(value)[:120], response.text)
        assert SECRET not in response.text
    for body in ({}, {"content": content}, {"revision": None}, {"content": content, "revision": 1}, {"content": content, "revision": None, "x": SECRET}, [], SECRET):
        response = site.owner.send("PUT", _url(application, part), body)
        assert response.status_code == 422, response.text
        assert SECRET not in response.text
    assert _saved(site.owner) == {}


# --- Who may do what ---


def test_every_request_needs_a_signed_in_account(site):
    application = site.owner.apply()
    _save(site.owner, application, "facts")
    before = _training(site.owner)
    for request in (("PUT", _url(application, "request"), {"content": {"text": SECRET}, "revision": None}), ("DELETE", _url(application), None)):
        response = site.owner.send(*request, {})
        assert response.status_code == 401, request
        assert SECRET not in response.text
    assert _training(site.owner) == before


def test_the_request_of_another_account_is_not_found_like_a_missing_one(site):
    theirs = site.other.apply()
    revision = _save(site.other, theirs, "request")["revision"]
    before = _training(site.other)
    answers = []
    for hidden in (theirs, {"id": theirs["id"] + 1000}):
        answers += [
            _put(site.owner, hidden, "request", {"text": SECRET}, revision), _put(site.owner, hidden, "request", {"text": SECRET}),
            site.owner.send("DELETE", _url(hidden)),
        ]
    assert answers[0].status_code == 404
    assert [_result(answer) for answer in answers] == [_result(answers[0])] * len(answers), "nothing tells the two apart"
    assert _training(site.other) == before


@pytest.mark.parametrize("part", ["Teacher", "preview", "message", "field", "details", "language", SECRET])
def test_an_unknown_part_is_not_found(site, part):
    response = _put(site.owner, site.owner.apply(), part, CONTENT["request"])
    assert response.status_code == 404
    assert SECRET not in response.text
    assert _saved(site.owner) == {}


def test_the_package_is_checked_first_then_the_application_the_part_and_the_content(site):
    application, missing = site.owner.apply(), {"id": 987654}
    bad = {"synthetic": SECRET}
    not_found = _result(site.owner.send("DELETE", _url(missing)))
    assert not_found[0] == 404
    assert _result(_put(site.owner, missing, "synthetic", bad)) == not_found, "the application before the part"
    assert _result(_put(site.owner, missing, "facts", bad)) == not_found, "the application before the content"
    assert _put(site.owner, application, "synthetic", bad).status_code == 404, "the part before the content"
    assert _put(site.owner, application, "facts", bad).status_code == 422
    site.owner.set_package("free")
    for target, part in ((missing, "synthetic"), (missing, "facts"), (application, "synthetic"), (application, "facts")):
        assert _result(_put(site.owner, target, part, bad)) == (403, NOT_INCLUDED)


@pytest.mark.parametrize("package, included", [
    (None, False), ("free", False), ("decision_clarity", False), ("application_prep", True), ("guided_support", True),
])
def test_the_package_decides_who_can_write_but_reading_and_deleting_always_work(site, package, included):
    application = site.owner.apply()
    revision = _save(site.owner, application, "request")["revision"]
    before = _saved(site.owner)
    site.owner.set_package(package)
    assert _training(site.owner) == {"can_edit": included, "cv": {}, "rephrase": False, "letters": {}, "recommendations": before}
    assert _started(site.owner) == [application["id"]]
    answer = _put(site.owner, application, "request", {"text": "New"}, revision)
    if included:
        assert answer.status_code == 200
    else:
        assert _result(answer) == (403, NOT_INCLUDED)
        assert _saved(site.owner) == before
    assert _result(site.owner.send("DELETE", _url(application))) == (200, {"deleted": True})
    assert _saved(site.owner) == {}


# --- Deleting ---


def test_deleting_a_request_deletes_nothing_else(site):
    application, another, theirs = site.owner.apply(), site.owner.apply(), site.other.apply()
    revision = _save(site.owner, application, "request", {"text": SECRET})["revision"]
    _save(site.owner, application, "facts", {**CONTENT["facts"], "work": SECRET})
    _save(site.owner, another, "request")
    _save(site.other, theirs, "request")
    _write_letter(site.owner, application)
    kept, letters, applications = _saved(site.owner)[str(another["id"])], _training(site.owner)["letters"], site.owner.applications()
    for _ in range(2):  # also when there is nothing
        assert _result(site.owner.send("DELETE", _url(application))) == (200, {"deleted": True})
        assert _saved(site.owner) == {str(another["id"]): kept}
        assert _started(site.owner) == [another["id"]]
    assert SECRET not in str(site.database.rows())
    assert _training(site.owner)["letters"] == letters and set(letters) == {str(application["id"])}
    assert set(_saved(site.other)) == {str(theirs["id"])}
    assert site.owner.applications() == applications
    assert _put(site.owner, application, "request", {"text": "Old tab"}, revision).status_code == 409, "an old tab does not bring it back"


def test_deleting_the_motivation_letter_or_the_cv_keeps_the_request(site):
    application = site.owner.apply()
    _save(site.owner, application, "facts")
    _write_letter(site.owner, application)
    before = _saved(site.owner)
    for path in (f"letters/{application['id']}", "cv"):
        assert site.owner.send("DELETE", f"{TRAINING}/{path}").status_code == 200
    assert _training(site.owner)["letters"] == {}
    assert _saved(site.owner) == before


def test_deleting_an_application_deletes_its_request(site):
    application, another = site.owner.apply(), site.owner.apply()
    for part in PARTS:
        _save(site.owner, application, part, {**CONTENT[part], next(reversed(CONTENT[part])): SECRET})
    _save(site.owner, another, "request")
    assert _result(site.owner.send("DELETE", f"{APPLICATIONS}/{application['id']}")) == (200, {"deleted": True})
    assert set(_saved(site.owner)) == {str(another["id"])}
    assert _started(site.owner) == [another["id"]]
    assert SECRET not in str(site.database.rows())
    assert _put(site.owner, application, "request", CONTENT["request"]).status_code == 404


# --- Privacy ---


def test_answers_are_not_cached(site):
    application = site.owner.apply()
    answers = [
        _put(site.owner, application, "request", CONTENT["request"]), site.owner.send("GET", TRAINING),
        _put(site.owner, application, "request", {"text": "Other"}, "unknown"), _put(site.owner, application, "synthetic", {}),
        _put(site.owner, {"id": 987654}, "request", CONTENT["request"]), site.owner.send("DELETE", _url(application)),
    ]
    site.owner.set_package("free")
    answers.append(_put(site.owner, application, "request", CONTENT["request"]))
    assert [answer.status_code for answer in answers] == [200, 200, 409, 404, 404, 200, 403]
    assert [answer.headers.get("Cache-Control") for answer in answers] == ["no-store"] * len(answers)


def test_what_the_student_wrote_is_never_in_errors_or_logs(site, caplog, capfd):
    caplog.set_level(logging.DEBUG)
    application = site.owner.apply()
    caplog.clear()
    capfd.readouterr()
    for part, content in CONTENT.items():
        _save(site.owner, application, part, {**content, next(reversed(content)): SECRET})
    refused = [
        _put(site.owner, application, "request", {"text": f"{SECRET} 2"}, "unknown"),
        _put(site.owner, application, "teacher", {**CONTENT["teacher"], "phone": SECRET}),
        site.client.put(_url(application, "facts"), content=f'{{"content": "{SECRET}', headers={"Content-Type": "application/json", **site.owner.headers}),
    ]
    assert [answer.status_code for answer in refused] == [409, 422, 422]
    assert [answer.text for answer in refused if SECRET in answer.text] == []
    assert site.owner.send("DELETE", _url(application)).status_code == 200
    assert set(site.app.held) == {0}, "a connection was still held as a response ended"
    logged = " ".join(f"{record.getMessage()} {vars(record)}" for record in caplog.records) + "".join(capfd.readouterr())
    assert [value for value in (SECRET, "synthetic_owner", "eyJ") if value in logged] == []

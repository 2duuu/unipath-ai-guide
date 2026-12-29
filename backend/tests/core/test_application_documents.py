"""The document checklist of an application (APPLY-3).

Contract: "Data", "API" and "Privacy" in docs/decisions/0024-document-checklist.md, on top of 0021.
Everything goes through the HTTP API. All names, notes and dates are synthetic. Older databases:
test_application_tables.py. Failures of the database: test_internal_errors.py.
"""
import logging
from datetime import timedelta

import pytest

from app.core import security
from app.db.database import SessionLocal, StudentProfileDB
from tests.core.quiz_profile_tokens import signed_token
from tests.core.test_applications import (  # noqa: F401
    APPLICATIONS, BAD_DATE_VALUES, BAD_LINES, NOT_INCLUDED, SECRET, SHORT, Student, _assert_now, _result, site,
)

DOCUMENTS = "/api/application-documents"
KINDS = ["diploma", "identity", "language_certificate", "cv", "motivation_letter", "recommendation_letter"]
KEYS = {
    "id", "application_id", "kind", "name", "status", "due_date", "note", "created_at", "source", "source_url",
    "academic_year",
}
NEW = {
    "kind": None, "name": None, "status": "todo", "due_date": None, "note": None, "source": "student",
    "source_url": None, "academic_year": None,
}
CV, TYPED = {"kind": "cv"}, {"name": "Synthetic portfolio"}


def _adding(application, *documents, **more):
    return {"application_id": application["id"], "documents": list(documents), **more}


def _add(student, application, *documents, **more):
    response = student.send("POST", DOCUMENTS, _adding(application, *documents, **more))
    assert response.status_code == 201, response.text
    assert set(response.json()) == {"documents"}
    return response.json()["documents"]


def _values(document, **changes):
    """The body that leaves this document as it is, apart from the changes."""
    which = "kind" if document["name"] is None else "name"
    return {which: document[which], **{key: document[key] for key in ("status", "due_date", "note")}, **changes}


def _change(student, document, body):
    response = student.send("PUT", f"{DOCUMENTS}/{document['id']}", body)
    assert response.status_code == 200, response.text
    return response.json()


def _listed(student):
    response = student.send("GET", APPLICATIONS)
    assert response.status_code == 200, response.text
    assert set(response.json()) - {"letters", "recommendations"} == {"can_edit", "applications", "dates", "documents", "reminder_days"}  # test_letters.py, test_recommendations.py
    return response.json()["documents"]


def _every_request(application, document):
    """Each request that changes documents, valid for the owner of these two entries."""
    return [
        ("POST", DOCUMENTS, _adding(application, TYPED)),
        ("PUT", f"{DOCUMENTS}/{document['id']}", {"name": "Changed", "status": "ready"}),
        ("DELETE", f"{DOCUMENTS}/{document['id']}", None),
    ]


# --- What a document is ---


@pytest.mark.parametrize("package", ["free", "application_prep"])
def test_a_new_account_has_no_documents(site, package):
    assert _listed(Student(site.client, "synthetic_new", package)) == []


def test_the_checklist_of_a_new_application_is_empty(site):
    site.owner.apply()
    site.owner.apply(program_id=site.programs[0])
    assert _listed(site.owner) == []


@pytest.mark.parametrize("sent", [*({"kind": kind} for kind in KINDS), TYPED], **SHORT)
def test_a_new_document(site, sent):
    application = site.owner.apply()
    [added] = _add(site.owner, application, sent)
    assert set(added) == KEYS
    assert added == {**NEW, **sent, "id": added["id"], "application_id": application["id"], "created_at": added["created_at"]}
    assert added["created_at"].endswith("Z")
    _assert_now(added["created_at"])
    assert _listed(site.owner) == [added]


def test_several_documents_come_back_in_the_order_sent_with_the_same_due_date(site):
    application = site.owner.apply()
    sent = [{"kind": "cv"}, {"name": "Synthetic Z"}, {"kind": "diploma"}, {"name": "Synthetic A"}]
    added = _add(site.owner, application, *sent, due_date="2027-03-01")
    assert added == [{**document, **NEW, **which, "due_date": "2027-03-01"} for document, which in zip(added, sent)]
    assert [document["id"] for document in added] == sorted({document["id"] for document in added})
    assert _listed(site.owner) == added


@pytest.mark.parametrize("more", [{}, {"due_date": None}], ids=["left-out", "null"])
def test_the_due_date_is_optional(site, more):
    [added] = _add(site.owner, site.owner.apply(), CV, **more)
    assert added["due_date"] is None


def test_documents_of_all_applications_are_listed_by_id(site):
    owner, first, second = site.owner, site.owner.apply(), site.owner.apply(program_id=site.programs[0])
    added = [
        *_add(owner, second, {"name": "Synthetic Z"}, CV, due_date="2030-01-01"),
        *_add(owner, first, {"name": "Synthetic B"}, CV),
        *_add(owner, second, {"name": "Synthetic A"}, due_date="2027-01-01"),
    ]
    assert _listed(owner) == added
    changed = _change(owner, added[0], {"kind": "diploma", "status": "sent", "due_date": "2026-01-01"})
    assert _listed(owner) == [changed, *added[1:]]


def test_adding_documents_changes_nothing_else(site):
    application = site.owner.apply()
    site.owner.add_date(application_id=application["id"])
    before = site.owner.overview()
    _add(site.owner, application, CV, TYPED, due_date="2027-03-01")
    assert site.owner.overview() == before  # a due date is not saved as a date
    assert _listed(site.other) == []


# --- Changing ---


def test_changing_a_document_replaces_all_of_it(site):
    first, second = _add(site.owner, site.owner.apply(), CV, TYPED, due_date="2027-03-01")
    everything = {"status": "in_progress", "due_date": "2027-04-02", "note": "First line\nSecond line"}
    changed = _change(site.owner, first, {**CV, **everything})
    assert changed == {**first, **everything}
    assert _listed(site.owner) == [changed, second]

    # What may be left out is empty afterwards.
    cleared = _change(site.owner, first, {**CV, "status": "sent"})
    assert cleared == {**first, "status": "sent", "due_date": None, "note": None}
    assert _change(site.owner, first, {**CV, "status": "todo", "due_date": None, "note": None}) == {
        **cleared, "status": "todo"}


@pytest.mark.parametrize("status", ["todo", "in_progress", "ready", "sent"])
def test_every_status_can_follow_every_other(site, status):
    [document] = _add(site.owner, site.owner.apply(), CV)
    for before in ("todo", "in_progress", "ready", "sent"):
        _change(site.owner, document, _values(document, status=before))
        assert _change(site.owner, document, _values(document, status=status)) == {**document, "status": status}
    assert _listed(site.owner) == [{**document, "status": status}]


def test_a_general_document_becomes_a_typed_one_and_back(site):
    [document] = _add(site.owner, site.owner.apply(), CV)
    renamed = _change(site.owner, document, {"name": "Synthetic CV", "status": "todo"})
    assert (renamed["kind"], renamed["name"]) == (None, "Synthetic CV")
    again = _change(site.owner, document, {"kind": "identity", "status": "todo"})
    assert (again["kind"], again["name"]) == ("identity", None)
    assert _listed(site.owner) == [again] == [{**document, "kind": "identity"}]


def test_the_application_cannot_be_changed(site):
    application, another = site.owner.apply(), site.owner.apply()
    [document] = _add(site.owner, application, CV)
    for id in (another["id"], application["id"]):
        response = site.owner.send("PUT", f"{DOCUMENTS}/{document['id']}", {**CV, "status": "todo", "application_id": id})
        assert response.status_code == 422
    assert _listed(site.owner) == [document]


# --- A general document is there once ---


@pytest.mark.parametrize("documents", [[CV], [{"kind": "diploma"}, TYPED, CV], [{"kind": "diploma"}, {"kind": "diploma"}]], **SHORT)
def test_a_second_one_of_a_kind_is_refused_with_all_others(site, documents):
    application = site.owner.apply()
    added = _add(site.owner, application, CV)
    assert site.owner.send("POST", DOCUMENTS, _adding(application, *documents)).status_code == 409
    assert _listed(site.owner) == added


def test_a_second_one_in_the_first_request_is_refused(site):
    application = site.owner.apply()
    assert site.owner.send("POST", DOCUMENTS, _adding(application, CV, TYPED, CV)).status_code == 409
    assert _listed(site.owner) == []


def test_a_change_cannot_make_a_second_one(site):
    cv, typed, diploma = _add(site.owner, site.owner.apply(), CV, TYPED, {"kind": "diploma"})
    for document in (typed, diploma):
        response = site.owner.send("PUT", f"{DOCUMENTS}/{document['id']}", {**CV, "status": "ready", "note": "Synthetic"})
        assert response.status_code == 409
    assert _listed(site.owner) == [cv, typed, diploma]
    # Its own kind is no duplicate.
    assert _change(site.owner, cv, {**CV, "status": "ready"})["status"] == "ready"


@pytest.mark.parametrize("free", ["delete", "rename"])
def test_a_kind_is_free_again_after_the_document_is_deleted_or_renamed(site, free):
    application = site.owner.apply()
    [document] = _add(site.owner, application, CV)
    if free == "delete":
        assert site.owner.send("DELETE", f"{DOCUMENTS}/{document['id']}").status_code == 200
    else:
        _change(site.owner, document, {"name": "Synthetic CV", "status": "todo"})
    _add(site.owner, application, CV)


def test_every_application_has_its_own_documents_and_typed_names_may_repeat(site):
    application, another, theirs = site.owner.apply(), site.owner.apply(), site.other.apply()
    general = [{"kind": kind} for kind in KINDS]
    first = _add(site.owner, application, *general, TYPED, TYPED)
    second = _add(site.owner, another, *general, TYPED)
    _add(site.owner, application, TYPED)
    _add(site.other, theirs, *general)
    changed = _change(site.owner, first[0], {"kind": "diploma", "status": "sent", "note": "Synthetic"})
    assert [document for document in _listed(site.owner) if document["application_id"] == another["id"]] == second
    assert changed in _listed(site.owner)


# --- How many ---


def test_one_request_adds_up_to_20(site):
    application = site.owner.apply()
    typed = [{"name": f"Synthetic {n}"} for n in range(21)]
    for documents in ([], typed):
        assert site.owner.send("POST", DOCUMENTS, _adding(application, *documents)).status_code == 422
    assert _listed(site.owner) == []
    assert len(_add(site.owner, application, *typed[:20])) == 20


def test_an_application_has_at_most_30(site):
    owner, application, another = site.owner, site.owner.apply(), site.owner.apply()
    typed = [{"name": f"Synthetic {n}"} for n in range(20)]
    added = _add(owner, application, *typed) + _add(owner, application, *typed[:9])
    for documents in ([CV, TYPED], typed):  # all or none
        assert owner.send("POST", DOCUMENTS, _adding(application, *documents)).status_code == 409
        assert _listed(owner) == added
    added += _add(owner, application, CV)
    assert owner.send("POST", DOCUMENTS, _adding(application, TYPED)).status_code == 409
    assert _listed(owner) == added

    # Another application has its own limit. A full list can still be changed, and deleting makes room for one.
    _add(owner, another, *typed)
    _change(owner, added[0], {"name": "Changed", "status": "ready"})
    assert owner.send("DELETE", f"{DOCUMENTS}/{added[1]['id']}").status_code == 200
    _add(owner, application, TYPED)
    assert owner.send("POST", DOCUMENTS, _adding(application, TYPED)).status_code == 409


# --- Deleting ---


def test_deleting_a_document_deletes_only_that_one(site):
    application = site.owner.apply()
    deleted, kept = _add(site.owner, application, {"name": SECRET}, CV)
    before = site.owner.overview()
    assert _result(site.owner.send("DELETE", f"{DOCUMENTS}/{deleted['id']}")) == (200, {"deleted": True})
    assert _listed(site.owner) == [kept]
    assert site.owner.overview() == before
    assert SECRET not in str(site.database.rows())
    assert site.owner.send("DELETE", f"{DOCUMENTS}/{deleted['id']}").status_code == 404


def test_deleting_an_application_deletes_its_documents_and_no_others(site):
    kept, deleted, theirs = site.owner.apply(), site.owner.apply(program_name=SECRET, university_name=SECRET), site.other.apply()
    documents = _add(site.owner, kept, CV, TYPED)
    their_documents = _add(site.other, theirs, CV, TYPED)
    [gone, _] = _add(site.owner, deleted, {"name": SECRET}, CV, due_date="2027-03-01")
    _change(site.owner, gone, {"name": SECRET, "status": "todo", "note": SECRET})
    site.owner.add_date(application_id=deleted["id"], title=SECRET)

    assert _result(site.owner.send("DELETE", f"{APPLICATIONS}/{deleted['id']}")) == (200, {"deleted": True})

    assert _listed(site.owner) == documents
    assert _listed(site.other) == their_documents
    assert site.owner.overview() == {"can_edit": True, "applications": [kept], "dates": []}
    assert SECRET not in str(site.database.rows())
    assert site.owner.send("DELETE", f"{DOCUMENTS}/{gone['id']}").status_code == 404


def test_a_request_for_a_deleted_document_never_reaches_a_newer_one(site):
    """A second tab can still show the deleted document, after another one was added."""
    application = site.owner.apply()
    [deleted] = _add(site.owner, application, {"name": "Deleted"})
    site.owner.send("DELETE", f"{DOCUMENTS}/{deleted['id']}")
    newer = _add(site.owner, application, {"name": "Newer"})
    assert site.owner.send("PUT", f"{DOCUMENTS}/{deleted['id']}", {**CV, "status": "sent"}).status_code == 404
    assert site.owner.send("DELETE", f"{DOCUMENTS}/{deleted['id']}").status_code == 404
    assert _listed(site.owner) == newer


# --- Signing in and other accounts ---


@pytest.mark.parametrize("kind", ["missing", "quiz profile", "refresh", "expired", "malformed"])
def test_every_request_needs_an_access_token(site, kind):
    application = site.owner.apply()
    added = _add(site.owner, application, TYPED)
    claims = {"user_id": site.owner.id, "profile_id": site.owner.id}
    token = {
        "missing": lambda: None,
        "quiz profile": lambda: signed_token({**claims, "type": "quiz_profile"}),
        "refresh": lambda: security.create_refresh_token(claims),
        "expired": lambda: security.create_access_token(claims, timedelta(minutes=-5)),
        "malformed": lambda: "not-a-jwt",
    }[kind]()
    headers = {} if token is None else {"Authorization": f"Bearer {token}"}
    for method, url, body in _every_request(application, added[0]):
        response = site.owner.send(method, url, body, headers)
        assert response.status_code == 401, (method, url)
        assert "Synthetic" not in response.text
    assert _listed(site.owner) == added


def test_a_deleted_account_is_signed_out(site):
    application = site.owner.apply()
    requests = _every_request(application, _add(site.owner, application, CV)[0])
    ghost = Student(site.client, "synthetic_ghost")
    with SessionLocal() as db:
        db.delete(db.get(StudentProfileDB, ghost.id))
        db.commit()
    assert [ghost.send(*request).status_code for request in requests] == [401] * 3


def test_entries_of_another_account_are_like_missing_ones(site):
    owner, other, missing = site.owner, site.other, 10**9
    mine, theirs = _add(owner, owner.apply(), CV), other.apply()
    [their_document] = _add(other, theirs, CV, due_date="2027-03-01")
    for method, url, body, their_id in (
        ("POST", DOCUMENTS, {"documents": [TYPED]}, theirs["id"]),
        ("POST", DOCUMENTS, {"documents": [CV]}, theirs["id"]),  # says nothing about what is there
        ("PUT", f"{DOCUMENTS}/{{}}", {**TYPED, "status": "ready"}, their_document["id"]),
        ("DELETE", f"{DOCUMENTS}/{{}}", None, their_document["id"]),
    ):
        answers = [
            _result(owner.send(method, url.format(id), {**body, "application_id": id} if method == "POST" else body))
            for id in (missing, their_id)
        ]
        assert answers[0][0] == 404, method
        assert answers[1] == answers[0], method
    assert (_listed(owner), _listed(other)) == (mine, [their_document])


@pytest.mark.parametrize("id", [0, -1, 2**63, 10**30])
def test_impossible_ids_are_refused(site, id):
    added = _add(site.owner, site.owner.apply(), CV)
    for method, url, body in (
        ("POST", DOCUMENTS, {"application_id": id, "documents": [TYPED]}),
        ("PUT", f"{DOCUMENTS}/{id}", {**TYPED, "status": "ready"}), ("DELETE", f"{DOCUMENTS}/{id}", None),
    ):
        response = site.owner.send(method, url, body)
        assert response.status_code in (404, 422), (method, response.text)
        assert response.json() != {"detail": "Not Found"}, "the address itself is unknown"
    assert _listed(site.owner) == added


# --- The package ---


@pytest.mark.parametrize("package, included", [
    (None, False), ("free", False), ("decision_clarity", False), ("synthetic_unknown", False),
    ("application_prep", True), ("guided_support", True),
])
def test_the_package_decides_who_can_add_and_change(site, package, included):
    application = site.owner.apply()
    added = _add(site.owner, application, CV)
    site.owner.set_package(package)
    assert _listed(site.owner) == added

    adding, changing, deleting = _every_request(application, added[0])
    answers = [site.owner.send(*adding), site.owner.send(*changing)]
    if included:
        assert [answer.status_code for answer in answers] == [201, 200]
    else:
        assert [_result(answer) for answer in answers] == [(403, NOT_INCLUDED)] * 2
        assert _listed(site.owner) == added
    # Deleting always works, one document and a whole application.
    assert _result(site.owner.send(*deleting)) == (200, {"deleted": True})
    assert _result(site.owner.send("DELETE", f"{APPLICATIONS}/{application['id']}")) == (200, {"deleted": True})
    assert _listed(site.owner) == []


# --- Accepted values ---


@pytest.mark.parametrize("text", [
    "Adeverință și științe", "Πτυχίο", "O'Brien & <b>Söhne</b> \"№ 1\"", "x", "ș" * 200, "CV",
], ids=["romanian", "greek", "punctuation", "1", "200-romanian", "like-a-general-one"])
def test_names_and_notes_come_back_as_written(site, text):
    [added] = _add(site.owner, site.owner.apply(), {"name": text})
    assert (added["kind"], added["name"]) == (None, text)
    changed = _change(site.owner, added, {"name": text, "status": "todo", "note": text})
    assert _listed(site.owner) == [changed] == [{**added, "note": text}]


def test_text_is_trimmed_before_its_length_counts(site):
    name, note = f"  {'n' * 200} ", f" {'t' * 1000}  "
    [added] = _add(site.owner, site.owner.apply(), {"name": name})
    assert added["name"] == name.strip()
    changed = _change(site.owner, added, {"name": name, "status": "todo", "note": note})
    assert (changed["name"], changed["note"]) == (name.strip(), note.strip())
    lines = _change(site.owner, added, {**TYPED, "status": "todo", "note": "First\r\nSecond"})
    assert lines["note"] == "First\nSecond"


@pytest.mark.parametrize("note", ["", "   ", None])
def test_an_empty_note_is_no_note(site, note):
    [added] = _add(site.owner, site.owner.apply(), CV)
    assert _change(site.owner, added, {**CV, "status": "todo", "note": note}) == added


@pytest.mark.parametrize("date", ["2000-01-01", "2100-12-31", "2028-02-29"])
def test_due_dates_at_the_limits(site, date):
    [added] = _add(site.owner, site.owner.apply(), CV, due_date=date)
    assert added["due_date"] == date
    changed = _change(site.owner, added, {**CV, "status": "todo"})
    assert _change(site.owner, changed, {**CV, "status": "todo", "due_date": date}) == added


# --- Refused values ---


def _assert_refused(site, make):
    """`make` gets an application and one of its documents and returns the requests."""
    application = site.owner.apply()
    added = _add(site.owner, application, CV)
    for method, url, body in make(application, f"{DOCUMENTS}/{added[0]['id']}"):
        response = site.owner.send(method, url, body)
        assert response.status_code == 422, (method, response.text)
        assert SECRET not in response.text
    assert _listed(site.owner) == added


@pytest.mark.parametrize("which", [
    *({"name": name} for name in BAD_LINES if name is not None),
    *({"kind": kind} for kind in ("", "CV", "cv ", "Diploma", "transcript", SECRET, 5, True, [SECRET], {"text": SECRET})),
    {}, {"name": None}, {"kind": None}, {"kind": None, "name": None}, {"kind": "diploma", "name": SECRET},
], **SHORT)
def test_a_document_is_either_general_or_typed(site, which):
    _assert_refused(site, lambda application, url: [
        ("POST", DOCUMENTS, _adding(application, which)),
        ("POST", DOCUMENTS, _adding(application, TYPED, which)),  # nor the valid one
        ("PUT", url, {**which, "status": "todo"}),
    ])


@pytest.mark.parametrize("status", [None, "", "done", "Ready", "to do", SECRET, 1, True, ["ready"]], **SHORT)
def test_other_statuses_are_refused(site, status):
    _assert_refused(site, lambda _, url: [("PUT", url, {**CV, "status": status})])


def test_a_change_needs_a_status(site):
    _assert_refused(site, lambda _, url: [("PUT", url, {**CV, "due_date": "2027-03-01", "note": SECRET})])


@pytest.mark.parametrize("date", [date for date in BAD_DATE_VALUES["date"] if date is not None], **SHORT)
def test_invalid_due_dates_are_refused(site, date):
    _assert_refused(site, lambda application, url: [
        ("POST", DOCUMENTS, _adding(application, TYPED, due_date=date)), ("PUT", url, {**CV, "status": "todo", "due_date": date})])


@pytest.mark.parametrize("note", BAD_DATE_VALUES["note"], **SHORT)
def test_invalid_notes_are_refused(site, note):
    _assert_refused(site, lambda _, url: [("PUT", url, {**CV, "status": "todo", "note": note})])


@pytest.mark.parametrize("extra", [
    "id", "created_at", "student_profile_id", "source", "source_url", "academic_year", "title", "done", "file", "url", "synthetic",
])
def test_unknown_fields_are_refused(site, extra):
    _assert_refused(site, lambda application, url: [
        ("POST", DOCUMENTS, _adding(application, TYPED, **{extra: SECRET})),
        ("POST", DOCUMENTS, _adding(application, {**TYPED, extra: SECRET})),
        ("PUT", url, {**CV, "status": "todo", extra: SECRET}),
    ])


@pytest.mark.parametrize("extra", [{"status": "ready"}, {"note": SECRET}, {"due_date": "2027-03-01"}], **SHORT)
def test_a_new_document_has_only_its_name(site, extra):
    def requests(application, _):
        yield "POST", DOCUMENTS, _adding(application, {**TYPED, **extra})
        if "due_date" not in extra:
            yield "POST", DOCUMENTS, _adding(application, TYPED, **extra)

    _assert_refused(site, requests)


@pytest.mark.parametrize("documents", [None, SECRET, 1, {}, CV, [None], [SECRET], [[CV]]], **SHORT)
def test_the_documents_are_a_list(site, documents):
    _assert_refused(site, lambda application, _: [("POST", DOCUMENTS, {"application_id": application["id"], "documents": documents})])


def test_an_application_and_documents_are_needed(site):
    _assert_refused(site, lambda application, _: [
        ("POST", DOCUMENTS, {"documents": [TYPED]}), ("POST", DOCUMENTS, {"application_id": application["id"]}),
        *(("POST", DOCUMENTS, {"application_id": id, "documents": [TYPED]}) for id in (None, "1", True, 1.5, [1])),
    ])


@pytest.mark.parametrize("content", ["[]", "null", f'"{SECRET}"', f'{{"name": "{SECRET}', f"{SECRET}", ""], **SHORT)
def test_a_body_that_is_not_an_object_is_refused(site, content):
    added = _add(site.owner, site.owner.apply(), CV)
    headers = {"Content-Type": "application/json", **site.owner.headers}
    for method, url in (("POST", DOCUMENTS), ("PUT", f"{DOCUMENTS}/{added[0]['id']}")):
        response = site.client.request(method, url, content=content, headers=headers)
        assert response.status_code == 422, method
        assert SECRET not in response.text
    assert _listed(site.owner) == added


# --- Privacy ---


def test_answers_are_not_cached(site):
    owner, application = site.owner, site.owner.apply()
    [document] = _add(owner, application, CV)
    requests = _every_request(application, document)
    answers = [owner.send(*request) for request in requests] + [owner.send("GET", APPLICATIONS)]
    assert [answer.status_code for answer in answers] == [201, 200, 200, 200]
    _add(owner, application, CV)
    refused = [
        owner.send("POST", DOCUMENTS, _adding(application, CV)),
        *(owner.send(*request) for request in requests[1:]),  # it is gone
        owner.send("POST", DOCUMENTS, {"application_id": application["id"] + 100, "documents": [TYPED]}),
    ]
    owner.set_package("free")
    refused += [owner.send(*request) for request in requests[:2]]
    assert [answer.status_code for answer in refused] == [409, 404, 404, 404, 403, 403]
    assert {answer.headers.get("Cache-Control") for answer in answers + refused} == {"no-store"}


def test_what_the_student_wrote_is_never_in_errors_or_logs(site, caplog, capfd):
    caplog.set_level(logging.DEBUG)
    caplog.clear()
    capfd.readouterr()
    owner, application = site.owner, site.owner.apply()
    named, written = {"name": f"{SECRET} name"}, {"name": f"{SECRET} name", "status": "ready", "note": f"{SECRET} note"}
    [document, cv] = _add(owner, application, named, CV)
    _change(owner, document, written)
    _listed(owner)
    url = f"{DOCUMENTS}/{document['id']}"
    refused = [
        owner.send("POST", DOCUMENTS, _adding(application, named, CV)),
        owner.send("PUT", url, {**CV, "status": "todo", "note": SECRET}),
        owner.send("PUT", f"{DOCUMENTS}/{document['id'] + 100}", written),
        owner.send("POST", DOCUMENTS, {"application_id": application["id"] + 100, "documents": [named]}),
        owner.send("POST", DOCUMENTS, _adding(application, {**named, **CV})),
        owner.send("POST", DOCUMENTS, _adding(application, named, due_date=SECRET)),
        owner.send("PUT", url, {**written, "status": SECRET}),
        owner.send("PUT", url, written, headers={}),
    ]
    owner.set_package("free")
    refused += [owner.send("POST", DOCUMENTS, _adding(application, named)), owner.send("PUT", url, written)]
    assert [answer.status_code for answer in refused] == [409, 409, 404, 404, 422, 422, 422, 401, 403, 403]
    assert [answer.text for answer in refused if SECRET in answer.text] == []
    assert owner.send("DELETE", url).status_code == 200

    assert set(site.app.held) == {0}, "a connection was still held as a response ended"
    logged = " ".join(f"{record.getMessage()} {vars(record)}" for record in caplog.records)
    logged += "".join(capfd.readouterr())
    assert [value for value in (SECRET, "synthetic_owner", "eyJ") if value in logged] == []

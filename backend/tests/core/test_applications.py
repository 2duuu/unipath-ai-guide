"""Applications and own deadlines (APPLY-1).

Contract: "Data", "API" and "Privacy" in docs/decisions/0021-applications-and-deadlines.md.
Everything goes through the HTTP API. All names, titles and dates are synthetic.
"""
import json
import logging
from datetime import datetime, timedelta, timezone

import pytest

from app.core import security
from app.db.database import ProgramDB, SessionLocal, StudentProfileDB, UniversityDB
from tests.core.quiz_profile_tokens import signed_token
from tests.core.synthetic_backend import ObservedApp, temporary_database
from tests.core.test_full_quiz_style_location import _add

APPLICATIONS, DATES = "/api/applications", "/api/application-dates"
APPLICATION_KEYS = {"id", "program_id", "program_name", "university_name", "created_at"}
DATE_KEYS = {
    "id", "application_id", "title", "date", "time", "time_zone", "note", "done", "source", "source_url",
    "academic_year", "created_at",
}
NOT_INCLUDED = {"detail": "Your package does not include this feature"}
SECRET = "synthetic-private-7c41"
ZONE = "Europe/Bucharest"
TYPED = {"program_name": "Synthetic Physics", "university_name": "Synthetic University"}
DATE = {
    "application_id": None, "title": "Online registration", "date": "2027-03-01", "time": None, "time_zone": None,
    "note": None,
}
TIMED = {"time": "09:30", "time_zone": ZONE}


class Student:
    """An account; its package includes the feature unless a test says otherwise."""

    def __init__(self, client, username, package="application_prep"):
        self.client = client
        with SessionLocal() as db:
            account = StudentProfileDB(username=username, email=f"{username}@example.com", package_tier=package)
            db.add(account)
            db.commit()
            self.id = account.id
        self.headers = {"Authorization": f"Bearer {security.create_access_token({'user_id': self.id})}"}

    def set_package(self, package):
        with SessionLocal() as db:
            db.get(StudentProfileDB, self.id).package_tier = package
            db.commit()

    def send(self, method, url, body=None, headers=None):
        # Escaped JSON, so that a test can also send text that is not valid Unicode.
        content = None if body is None else json.dumps(body)
        headers = self.headers if headers is None else headers
        return self.client.request(method, url, content=content, headers={"Content-Type": "application/json", **headers})

    def _answer(self, status, *request):
        response = self.send(*request)
        assert response.status_code == status, response.text
        return response.json()

    def apply(self, **body):
        return self._answer(201, "POST", APPLICATIONS, body or TYPED)

    def add_date(self, **changes):
        return self._answer(201, "POST", DATES, {**DATE, **changes})

    def change_date(self, entry, /, **changes):
        body = {key: entry[key] for key in (*DATE, "done")}
        return self._answer(200, "PUT", f"{DATES}/{entry['id']}", {**body, **changes})

    def overview(self):
        answer = self._answer(200, "GET", APPLICATIONS)
        answer.pop("reminder_days", None)  # test_reminder_settings.py
        answer.pop("documents", None)  # test_application_documents.py
        answer.pop("letters", None)  # test_letters.py
        answer.pop("recommendations", None)  # test_recommendations.py
        assert set(answer) == {"can_edit", "applications", "dates"}
        return answer

    def dates(self):
        return self.overview()["dates"]

    def applications(self):
        return self.overview()["applications"]


class Site:
    """Two accounts and three catalog programs. Nobody has an application yet."""

    def __init__(self, database):
        self.database = database
        self.app = ObservedApp(database)
        self.client = self.app.client()
        for name in ("Informatică", "Law", "Medicine"):
            _add(f"Synthetic {name}")
        with SessionLocal() as db:
            self.programs = [id for (id,) in db.query(ProgramDB.id).order_by(ProgramDB.id)]
        self.owner = Student(self.client, "synthetic_owner")
        self.other = Student(self.client, "synthetic_other")
        self.app.held.clear()


@pytest.fixture
def site(tmp_path):
    with temporary_database(tmp_path / "applications.db") as database:
        yield Site(database)


def _result(response):
    return response.status_code, response.json()


def _every_request(application, date):
    """Each of the seven requests, valid for the owner of these two entries."""
    return [
        ("GET", APPLICATIONS, None),
        ("POST", APPLICATIONS, TYPED),
        ("PUT", f"{APPLICATIONS}/{application['id']}", {**TYPED, "program_name": "Changed"}),
        ("POST", DATES, DATE),
        ("PUT", f"{DATES}/{date['id']}", {**DATE, "title": "Changed", "done": True}),
        ("DELETE", f"{DATES}/{date['id']}", None),
        ("DELETE", f"{APPLICATIONS}/{application['id']}", None),
    ]


def _assert_now(created_at):
    moment = datetime.fromisoformat(created_at.replace("Z", "+00:00"))
    moment = moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)
    assert abs(datetime.now(timezone.utc) - moment) < timedelta(minutes=1)


# --- Applications ---


def test_a_new_account_has_nothing(site):
    assert site.owner.overview() == {"can_edit": True, "applications": [], "dates": []}


def test_a_typed_application(site):
    added = site.owner.apply(**TYPED)
    assert set(added) == APPLICATION_KEYS
    assert added == {**added, "program_id": None, **TYPED}
    _assert_now(added["created_at"])
    assert site.owner.applications() == [added]


def test_an_application_from_the_catalog_takes_its_names(site):
    added = site.owner.apply(program_id=site.programs[0])
    assert set(added) == APPLICATION_KEYS
    assert added == {
        **added, "program_id": site.programs[0], "program_name": "Synthetic Informatică",
        "university_name": "University of Synthetic Informatică",
    }
    _assert_now(added["created_at"])
    assert site.owner.applications() == [added]


def test_an_application_keeps_its_names_when_the_catalog_changes(site):
    added = [site.owner.apply(program_id=program) for program in site.programs[:2]]
    with SessionLocal() as db:
        db.query(ProgramDB).update({"name": "Renamed"})
        db.query(UniversityDB).update({"name": UniversityDB.name + " (renamed)"})
        db.delete(db.get(ProgramDB, site.programs[1]))
        db.commit()
    names = [(item["program_name"], item["university_name"]) for item in added]
    assert [(item["program_name"], item["university_name"]) for item in site.owner.applications()] == names


def test_a_program_that_is_not_in_the_catalog_is_not_found(site):
    added = site.owner.apply(program_id=site.programs[0])
    assert site.owner.send("POST", APPLICATIONS, {"program_id": max(site.programs) + 1}).status_code == 404
    assert site.owner.applications() == [added]


def test_a_catalog_program_is_added_once_per_account(site):
    program = {"program_id": site.programs[0]}
    added = site.owner.apply(**program)
    assert site.owner.send("POST", APPLICATIONS, program).status_code == 409
    assert site.owner.applications() == [added]
    # Another program and another account are no duplicates, and after deleting it can be added again.
    site.owner.apply(program_id=site.programs[1])
    site.other.apply(**program)
    assert _result(site.owner.send("DELETE", f"{APPLICATIONS}/{added['id']}")) == (200, {"deleted": True})
    site.owner.apply(**program)


def test_applications_are_listed_by_creation(site):
    added = [
        site.owner.apply(program_name="Synthetic Z", university_name="Synthetic Z"),
        site.owner.apply(program_id=site.programs[2]),
        site.owner.apply(program_name="Synthetic A", university_name="Synthetic A"),
        site.owner.apply(program_id=site.programs[0]),
    ]
    assert site.owner.applications() == added
    changed = {"program_name": "Synthetic B", "university_name": "Synthetic B"}
    assert site.owner.send("PUT", f"{APPLICATIONS}/{added[0]['id']}", changed).status_code == 200
    assert [item["id"] for item in site.owner.applications()] == [item["id"] for item in added]


def test_changing_a_typed_application(site):
    added, another = site.owner.apply(), site.owner.apply(program_name="Another", university_name="Another")
    date = site.owner.add_date(application_id=added["id"])
    changed = {"program_name": "Synthetic Chemistry", "university_name": "Synthetic Academy"}
    answer = site.owner.send("PUT", f"{APPLICATIONS}/{added['id']}", changed)
    assert _result(answer) == (200, {**added, **changed})
    assert site.owner.overview() == {"can_edit": True, "applications": [{**added, **changed}, another], "dates": [date]}


def test_an_application_from_the_catalog_cannot_be_changed(site):
    added = site.owner.apply(program_id=site.programs[0])
    assert site.owner.send("PUT", f"{APPLICATIONS}/{added['id']}", TYPED).status_code == 409
    assert site.owner.applications() == [added]


# --- Dates ---


def test_a_personal_date(site):
    added = site.owner.add_date()
    assert set(added) == DATE_KEYS
    official = {"source": "student", "source_url": None, "academic_year": None}
    assert added == {**DATE, "id": added["id"], "done": False, **official, "created_at": added["created_at"]}
    assert added["done"] is False
    assert site.owner.dates() == [added]


def test_a_date_of_an_application_with_everything(site):
    values = {"application_id": site.owner.apply()["id"], **TIMED, "note": "First line\nSecond line"}
    added = site.owner.add_date(**values)
    assert set(added) == DATE_KEYS
    assert added == {**added, **DATE, **values, "done": False, "source": "student"}
    assert site.owner.dates() == [added]


def test_changing_a_date(site):
    first, second = site.owner.apply(), site.owner.apply(program_id=site.programs[0])
    another = site.owner.add_date(date="2030-01-01")
    date = site.owner.add_date(application_id=first["id"])
    values = {
        "application_id": second["id"], "title": "Exam", "date": "2027-04-02", **TIMED, "note": "Room 5", "done": True,
    }
    changed = site.owner.change_date(date, **values)
    assert changed == {**date, **values}
    assert changed["done"] is True
    assert site.owner.dates() == [changed, another]

    # Everything optional can be taken away again, and a finished date can be reopened.
    cleared = {"application_id": None, "time": None, "time_zone": None, "note": None, "done": False}
    changed = site.owner.change_date(changed, **cleared)
    assert changed == {**date, **values, **cleared}
    assert site.owner.dates() == [changed, another]


def test_a_date_keeps_the_moment_when_it_was_added(site):
    added = site.owner.add_date()
    assert added["created_at"].endswith("Z")
    _assert_now(added["created_at"])
    later = site.owner.add_date(title="Second", **TIMED)
    assert later["created_at"] > added["created_at"]

    changes = [{"title": "Changed", "date": "2028-05-01", **TIMED}, {"done": True}, {"done": False}]
    for change in changes:
        assert site.owner.change_date(added, **change)["created_at"] == added["created_at"], change
        assert {date["id"]: date["created_at"] for date in site.owner.dates()} == {
            added["id"]: added["created_at"], later["id"]: later["created_at"]}


@pytest.mark.parametrize("value", ["2020-01-01T00:00:00Z", None])
def test_no_request_can_say_when_a_date_was_added(site, value):
    date = site.owner.add_date()
    _assert_refused(site.owner, _date_requests(date, {"created_at": value}))


def test_dates_are_ordered_by_date_then_without_a_time_then_by_time_then_by_id(site):
    owner, application = site.owner, site.owner.apply()["id"]
    late = owner.add_date(date="2027-03-02", time="18:00", time_zone=ZONE)
    next_year = owner.add_date(date="2028-01-01")
    early = owner.add_date(date="2027-03-02", time="08:05", time_zone=ZONE, application_id=application)
    late_again = owner.add_date(date="2027-03-02", time="18:00", time_zone=ZONE, title="A", application_id=application)
    all_day = owner.add_date(date="2027-03-02", title="Z")
    all_day_again = owner.add_date(date="2027-03-02", title="A")
    midnight = owner.add_date(date="2027-03-02", time="00:00", time_zone=ZONE)
    first = owner.add_date(date="2026-12-31", time="23:59", time_zone=ZONE)
    assert owner.dates() == [first, all_day, all_day_again, midnight, early, late, late_again, next_year]

    moved = owner.change_date(first, date="2027-03-02", time="12:00", done=True)
    assert owner.dates() == [all_day, all_day_again, midnight, early, moved, late, late_again, next_year]


# --- Deleting ---


def test_deleting_a_date_deletes_only_that_date(site):
    application = site.owner.apply()
    deleted, kept = [site.owner.add_date(application_id=application["id"], title=title) for title in (SECRET, "Kept")]
    assert _result(site.owner.send("DELETE", f"{DATES}/{deleted['id']}")) == (200, {"deleted": True})
    assert site.owner.overview() == {"can_edit": True, "applications": [application], "dates": [kept]}
    assert SECRET not in str(site.database.rows())
    assert site.owner.send("DELETE", f"{DATES}/{deleted['id']}").status_code == 404


def test_deleting_an_application_deletes_its_dates_and_no_others(site):
    kept = site.owner.apply(program_id=site.programs[0])
    deleted = site.owner.apply(program_name=SECRET, university_name=SECRET)
    theirs = site.other.apply()
    their_date = site.other.add_date(application_id=theirs["id"])
    for title in ("Exam", "Documents"):
        site.owner.add_date(application_id=deleted["id"], title=title, note=SECRET, date="2027-01-01")
    dates = [site.owner.add_date(application_id=kept["id"]), site.owner.add_date(title="Personal")]

    assert _result(site.owner.send("DELETE", f"{APPLICATIONS}/{deleted['id']}")) == (200, {"deleted": True})

    assert site.owner.overview() == {"can_edit": True, "applications": [kept], "dates": dates}
    assert site.other.overview() == {"can_edit": True, "applications": [theirs], "dates": [their_date]}
    assert SECRET not in str(site.database.rows())
    assert site.owner.send("DELETE", f"{APPLICATIONS}/{deleted['id']}").status_code == 404


def test_a_request_for_a_deleted_date_never_reaches_a_newer_one(site):
    """A second tab can still show the deleted date, after another one was added."""
    deleted = site.owner.add_date(title="Deleted")
    site.owner.send("DELETE", f"{DATES}/{deleted['id']}")
    newer = site.owner.add_date(title="Newer", date="2027-04-02")

    body = {**{key: deleted[key] for key in DATE}, "done": True}
    assert site.owner.send("PUT", f"{DATES}/{deleted['id']}", body).status_code == 404
    assert site.owner.send("DELETE", f"{DATES}/{deleted['id']}").status_code == 404
    assert site.owner.overview()["dates"] == [newer]


def test_a_request_for_a_deleted_application_never_reaches_a_newer_one(site):
    deleted = site.owner.apply()
    site.owner.send("DELETE", f"{APPLICATIONS}/{deleted['id']}")
    newer = site.owner.apply(program_name="Newer", university_name="Synthetic University")
    date = site.owner.add_date(application_id=newer["id"])

    assert site.owner.send("POST", DATES, {**DATE, "application_id": deleted["id"]}).status_code == 404
    assert site.owner.send("DELETE", f"{APPLICATIONS}/{deleted['id']}").status_code == 404
    assert site.owner.overview() == {"can_edit": True, "applications": [newer], "dates": [date]}


# --- Signing in and other accounts ---


@pytest.mark.parametrize("kind", ["missing", "quiz profile", "refresh", "expired", "malformed"])
def test_every_request_needs_an_access_token(site, kind):
    application = site.owner.apply()
    date = site.owner.add_date()
    before = site.owner.overview()
    claims = {"user_id": site.owner.id, "profile_id": site.owner.id}
    token = {
        "missing": lambda: None,
        "quiz profile": lambda: signed_token({**claims, "type": "quiz_profile"}),
        "refresh": lambda: security.create_refresh_token(claims),
        "expired": lambda: security.create_access_token(claims, timedelta(minutes=-5)),
        "malformed": lambda: "not-a-jwt",
    }[kind]()
    headers = {} if token is None else {"Authorization": f"Bearer {token}"}
    for method, url, body in _every_request(application, date):
        response = site.owner.send(method, url, body, headers)
        assert response.status_code == 401, (method, url)
        assert "Synthetic" not in response.text
    assert site.owner.overview() == before


def test_a_deleted_account_is_signed_out(site):
    requests = _every_request(site.owner.apply(), site.owner.add_date())
    ghost = Student(site.client, "synthetic_ghost")
    with SessionLocal() as db:
        db.delete(db.get(StudentProfileDB, ghost.id))
        db.commit()
    assert [ghost.send(*request).status_code for request in requests] == [401] * 7


def test_entries_of_another_account_are_like_missing_ones(site):
    owner, other = site.owner, site.other
    typed, from_catalog = other.apply(), other.apply(program_id=site.programs[0])
    their_date = other.add_date(application_id=typed["id"])
    missing = 10**9
    mine = owner.add_date(title="Mine")
    before = owner.overview(), other.overview()
    assert before[0] == {"can_edit": True, "applications": [], "dates": [mine]}

    # A missing application or date, and the same request for one of the other account.
    for theirs in (typed["id"], from_catalog["id"]):
        for method, url, body in (
            ("PUT", f"{APPLICATIONS}/{{}}", TYPED),
            ("DELETE", f"{APPLICATIONS}/{{}}", None),
            ("POST", DATES, {**DATE, "application_id": "id"}),
            ("PUT", f"{DATES}/{mine['id']}", {**DATE, "application_id": "id", "done": True}),
        ):
            answers = []
            for id in (missing, theirs):
                sent = {**body, "application_id": id} if body and "application_id" in body else body
                answers.append(_result(owner.send(method, url.format(id), sent)))
            assert answers[0][0] == 404, (method, url)
            assert answers[1] == answers[0], (method, url)
    for method, body in (("PUT", {**DATE, "done": True}), ("DELETE", None)):
        answers = [_result(owner.send(method, f"{DATES}/{id}", body)) for id in (missing, their_date["id"])]
        assert answers[0][0] == 404, method
        assert answers[1] == answers[0], method
    assert (owner.overview(), other.overview()) == before


@pytest.mark.parametrize("id", [0, -1, 2**63, 10**30])
def test_impossible_ids_are_refused(site, id):
    site.owner.apply()
    date = site.owner.add_date()
    before = site.owner.overview()
    for method, url, body in (
        ("PUT", f"{APPLICATIONS}/{id}", TYPED), ("DELETE", f"{APPLICATIONS}/{id}", None),
        ("PUT", f"{DATES}/{id}", {**DATE, "done": True}), ("DELETE", f"{DATES}/{id}", None),
        ("POST", APPLICATIONS, {"program_id": id}), ("POST", DATES, {**DATE, "application_id": id}),
        ("PUT", f"{DATES}/{date['id']}", {**DATE, "application_id": id, "done": True}),
    ):
        assert site.owner.send(method, url, body).status_code in (404, 422), (method, url)
    assert site.owner.overview() == before


# --- The package ---


@pytest.mark.parametrize("package, included", [
    (None, False), ("free", False), ("decision_clarity", False), ("synthetic_unknown", False),
    ("application_prep", True), ("guided_support", True),
])
def test_the_package_decides_who_can_add_and_change(site, package, included):
    typed = site.owner.apply()
    date = site.owner.add_date(application_id=typed["id"])
    before = site.owner.overview()
    site.owner.set_package(package)
    assert site.owner.overview() == {**before, "can_edit": included}

    requests = [request for request in _every_request(typed, date) if request[0] in ("POST", "PUT")]
    requests.append(("POST", APPLICATIONS, {"program_id": site.programs[0]}))
    assert len(requests) == 5
    answers = [site.owner.send(*request) for request in requests]
    if included:
        assert [answer.status_code for answer in answers] == [201, 200, 201, 200, 201]
    else:
        assert [_result(answer) for answer in answers] == [(403, NOT_INCLUDED)] * 5
        assert site.owner.overview() == {**before, "can_edit": False}

    # Deleting always works.
    for url in (f"{DATES}/{date['id']}", f"{APPLICATIONS}/{typed['id']}"):
        assert _result(site.owner.send("DELETE", url)) == (200, {"deleted": True})


def test_the_package_is_read_at_each_request(site):
    student = Student(site.client, "synthetic_changing", package="free")
    assert _result(student.send("POST", DATES, DATE)) == (403, NOT_INCLUDED)
    student.set_package("application_prep")  # with the same token
    assert student.overview()["can_edit"] is True
    student.add_date()
    student.set_package("free")
    assert student.overview()["can_edit"] is False
    assert _result(student.send("POST", DATES, DATE)) == (403, NOT_INCLUDED)
    assert len(student.dates()) == 1


# --- Accepted values ---


@pytest.mark.parametrize("text", [
    "Informatică și științe, Iași", "INFORMATICĂ ȘI ȚESĂTORIE", "Πανεπιστήμιο Αθηνών", "Софийски университет",
    "O'Brien & <b>Söhne</b> \"№ 1\"", "x", "ș" * 200, "Ж" * 200,
], ids=["romanian", "romanian-capitals", "greek", "cyrillic", "punctuation", "1", "200-romanian", "200-cyrillic"])
def test_names_titles_and_notes_come_back_as_written(site, text):
    names = {"program_name": text, "university_name": text}
    added = site.owner.apply(**names)
    date = site.owner.add_date(title=text, note=text)
    assert {key: added[key] for key in names} == names
    assert (date["title"], date["note"]) == (text, text)
    changed = site.owner.send("PUT", f"{APPLICATIONS}/{site.owner.apply()['id']}", names).json()
    assert {key: changed[key] for key in names} == names
    assert site.owner.change_date(date) == date
    assert site.owner.overview() == {"can_edit": True, "applications": [added, changed], "dates": [date]}


def test_text_is_trimmed_before_its_length_counts(site):
    names = {"program_name": f"  {'p' * 200} ", "university_name": f" {'u' * 200}  "}
    trimmed = {key: value.strip() for key, value in names.items()}
    added = site.owner.apply(**names)
    assert added == {**added, **trimmed}
    changed = site.owner.send("PUT", f"{APPLICATIONS}/{site.owner.apply()['id']}", names)
    assert changed.json() == {**changed.json(), **trimmed}

    date = site.owner.add_date(title=f"  {'t' * 200} ", note=f"  {'n' * 1000} ")
    assert (date["title"], date["note"]) == ("t" * 200, "n" * 1000)
    changed = site.owner.change_date(date, title="  Exam  ", note="  a  b  ")
    assert (changed["title"], changed["note"]) == ("Exam", "a  b")
    assert site.owner.dates() == [changed]


@pytest.mark.parametrize("note", ["", "   ", None])
def test_an_empty_note_is_no_note(site, note):
    date = site.owner.add_date(note=note)
    assert date["note"] is None
    written = site.owner.change_date(date, note="Something")
    assert site.owner.change_date(written, note=note)["note"] is None
    assert site.owner.dates() == [date]


@pytest.mark.parametrize("values", [
    {"date": "2000-01-01"}, {"date": "2100-12-31"}, {"date": "2028-02-29"}, {"date": "2000-02-29"},
    {"time": "00:00", "time_zone": ZONE}, {"time": "23:59", "time_zone": ZONE},
    {"time": "09:30", "time_zone": "UTC"}, {"time": "09:30", "time_zone": "America/Argentina/Buenos_Aires"},
], ids=lambda values: " ".join(values.values()))
def test_dates_and_times_at_the_limits(site, values):
    date = site.owner.add_date(**values)
    assert date == {**date, **DATE, **values}
    another = site.owner.add_date()
    assert site.owner.change_date(another, **values) == {**another, **values}


# --- Refused values ---

NOT_TEXT = [None, 5, True, [SECRET], {"text": SECRET}]
CONTROL = [f"{SECRET}{character}x" for character in "\x00\x07\t\x1b\x7f\x85"]
BAD_LINES = ["", "   ", SECRET + "x" * (201 - len(SECRET)), f"{SECRET}\nx", f"{SECRET}\ud800", *CONTROL, *NOT_TEXT]
BAD_DATE_VALUES = {
    "title": BAD_LINES,
    "note": [SECRET + "x" * (1001 - len(SECRET)), f"{SECRET}\ud800", *CONTROL, *NOT_TEXT[1:]],
    "date": [
        "1999-12-31", "2101-01-01", "2027-02-29", "2100-02-29", "2027-04-31", "2027-13-01", "2027-00-10", "0000-01-01",
        "2027-2-3", "20270203", "2027-W05-3", "03.02.2027", "2027-02-03T00:00:00", "٢٠٢٧-٠٢-٠٣", "", SECRET,
        20270203, *NOT_TEXT,
    ],
}
BAD_TIMES = [
    "24:00", "23:60", "-1:00", "9:30", "0930", "09:30:00", "09:30Z", "09:30+02:00", "9:30 PM", "٠٩:٣٠", "", SECRET,
    930, *NOT_TEXT[2:],
]
BAD_ZONES = [
    "", "Europe/Atlantis", "Europe", "+02:00", "Europe/București", "../../etc/passwd", "/usr/share/zoneinfo/UTC",
    "UTC\x00", f"Europe/{SECRET}", "x" * 10_000, *NOT_TEXT[1:],
]
SHORT = {"ids": lambda value: ascii(value)[:60]}


def _assert_refused(student, requests):
    before = student.overview()
    for method, url, body in requests:
        response = student.send(method, url, body)
        assert response.status_code == 422, (method, response.text)
        assert SECRET not in response.text
    assert student.overview() == before


def _date_requests(date, changes):
    return [
        ("POST", DATES, {**DATE, **changes}),
        ("PUT", f"{DATES}/{date['id']}", {**DATE, "done": False, **changes}),
    ]


@pytest.mark.parametrize("field, value", [
    (field, value) for field, values in BAD_DATE_VALUES.items() for value in values], **SHORT)
def test_invalid_titles_notes_and_dates_are_refused(site, field, value):
    _assert_refused(site.owner, _date_requests(site.owner.add_date(), {field: value}))


@pytest.mark.parametrize("changes", [
    *({"time": time, "time_zone": ZONE} for time in BAD_TIMES),
    *({"time": "09:30", "time_zone": zone} for zone in BAD_ZONES),
    {"time": "09:30", "time_zone": None}, {"time": None, "time_zone": ZONE},
], **SHORT)
def test_invalid_times_and_time_zones_are_refused(site, changes):
    _assert_refused(site.owner, _date_requests(site.owner.add_date(**TIMED), changes))


@pytest.mark.parametrize("value", [True, "1", 1.5, [1], {"id": 1}], **SHORT)
def test_an_application_id_or_program_id_of_the_wrong_type_is_refused(site, value):
    site.owner.apply()  # so that a value read as 1 would be found
    requests = _date_requests(site.owner.add_date(), {"application_id": value})
    _assert_refused(site.owner, [*requests, ("POST", APPLICATIONS, {"program_id": value})])


@pytest.mark.parametrize("done", [None, 1, 0, "true", "", [True]], **SHORT)
def test_done_must_be_true_or_false(site, done):
    _assert_refused(site.owner, _date_requests(site.owner.add_date(), {"done": done})[1:])


@pytest.mark.parametrize("name", ["program_name", "university_name"])
@pytest.mark.parametrize("value", BAD_LINES, **SHORT)
def test_invalid_names_are_refused(site, name, value):
    body = {**TYPED, name: value}
    typed = site.owner.apply()
    _assert_refused(site.owner, [("POST", APPLICATIONS, body), ("PUT", f"{APPLICATIONS}/{typed['id']}", body)])


def test_an_application_is_either_from_the_catalog_or_typed(site):
    typed, program = site.owner.apply(), {"program_id": site.programs[0]}
    neither_or_half = [{}, {"program_name": SECRET}, {"university_name": SECRET}]
    both = [{**program, **TYPED}, {**program, "program_name": SECRET}, {**program, "university_name": SECRET}]
    _assert_refused(site.owner, [
        *(("POST", APPLICATIONS, body) for body in neither_or_half + both),
        *(("PUT", f"{APPLICATIONS}/{typed['id']}", body) for body in [program, *neither_or_half, *both]),
    ])


@pytest.mark.parametrize("extra", ["id", "created_at", "account_id", "student_profile_id", "source", "synthetic"])
def test_unknown_fields_are_refused(site, extra):
    typed, date = site.owner.apply(), site.owner.add_date()
    requests = [
        ("POST", APPLICATIONS, {**TYPED, extra: SECRET}),
        ("POST", APPLICATIONS, {"program_id": site.programs[0], extra: SECRET}),
        ("PUT", f"{APPLICATIONS}/{typed['id']}", {**TYPED, extra: SECRET}),
        *_date_requests(date, {extra: SECRET}),
    ]
    _assert_refused(site.owner, requests)


@pytest.mark.parametrize("extra", [
    {"done": True}, {"done": False}, {"source_url": "https://example.com"}, {"academic_year": "2027-2028"},
], **SHORT)
def test_a_new_date_cannot_be_done_or_official(site, extra):
    site.owner.add_date()
    _assert_refused(site.owner, [("POST", DATES, {**DATE, **extra})])


@pytest.mark.parametrize("missing", ["title", "date"])
def test_a_date_needs_a_title_and_a_day(site, missing):
    requests = _date_requests(site.owner.add_date(), {})
    _assert_refused(site.owner, [
        (method, url, {key: value for key, value in body.items() if key != missing}) for method, url, body in requests])


@pytest.mark.parametrize("content", ["[]", "null", f'"{SECRET}"', f'{{"title": "{SECRET}', f"{SECRET}"], **SHORT)
def test_a_body_that_is_not_an_object_is_refused(site, content):
    typed, date = site.owner.apply(), site.owner.add_date()
    before = site.owner.overview()
    headers = {"Content-Type": "application/json", **site.owner.headers}
    for method, url, body in _every_request(typed, date):
        if body is not None:
            response = site.client.request(method, url, content=content, headers=headers)
            assert response.status_code == 422, (method, url)
            assert SECRET not in response.text
    assert site.owner.overview() == before


# --- Limits ---


def test_an_account_has_at_most_50_applications(site):
    owner = site.owner
    added = [owner.apply(program_id=site.programs[0])]
    added += [owner.apply(program_name=f"Synthetic {n}", university_name="Synthetic") for n in range(49)]
    for body in (TYPED, {"program_id": site.programs[1]}):
        assert owner.send("POST", APPLICATIONS, body).status_code == 409
    assert owner.applications() == added

    # Another account has its own limit. A full list can still be changed, and deleting makes room for one.
    site.other.apply()
    assert owner.send("PUT", f"{APPLICATIONS}/{added[1]['id']}", TYPED).status_code == 200
    owner.add_date()
    assert owner.send("DELETE", f"{APPLICATIONS}/{added[2]['id']}").status_code == 200
    owner.apply()
    assert owner.send("POST", APPLICATIONS, TYPED).status_code == 409


def test_an_account_has_at_most_500_dates(site):
    owner = site.owner
    applications = [None, owner.apply()["id"], owner.apply()["id"]]
    added = [owner.add_date(application_id=applications[n % 3], title=f"Synthetic {n}") for n in range(500)]
    for application in applications:
        assert owner.send("POST", DATES, {**DATE, "application_id": application}).status_code == 409
    assert owner.dates() == added

    site.other.add_date()
    owner.change_date(added[0], done=True)
    assert owner.send("DELETE", f"{DATES}/{added[1]['id']}").status_code == 200
    owner.add_date()
    assert owner.send("POST", DATES, DATE).status_code == 409


# --- Privacy ---


def test_answers_are_not_cached(site):
    typed, date = site.owner.apply(), site.owner.add_date()
    program = {"program_id": site.programs[0]}
    from_catalog = site.owner.apply(**program)
    requests = _every_request(typed, date)
    answers = [site.owner.send(*request) for request in requests]
    assert [answer.status_code for answer in answers] == [200, 201, 200, 201, 200, 200, 200]

    refused = [
        site.owner.send("POST", APPLICATIONS, program),
        site.owner.send("PUT", f"{APPLICATIONS}/{from_catalog['id']}", TYPED),
        *(site.owner.send(*request) for request in requests if request[1][-1].isdigit()),  # both are gone
        site.owner.send("POST", APPLICATIONS, {"program_id": max(site.programs) + 1}),
        site.owner.send("POST", DATES, {**DATE, "application_id": typed["id"]}),
    ]
    site.owner.set_package("free")
    refused += [site.owner.send(*request) for request in requests if request[0] == "POST"]
    assert [answer.status_code for answer in refused] == [409, 409, *[404] * 6, 403, 403]
    assert [answer.headers.get("Cache-Control") for answer in answers + refused] == ["no-store"] * 17


def test_what_the_student_wrote_is_never_in_errors_or_logs(site, caplog, capfd):
    caplog.set_level(logging.DEBUG)
    caplog.clear()
    capfd.readouterr()
    owner, names = site.owner, {"program_name": f"{SECRET} program", "university_name": f"{SECRET} university"}
    written = {**DATE, "title": f"{SECRET} title", "note": f"{SECRET} note"}
    typed, from_catalog = owner.apply(**names), owner.apply(program_id=site.programs[0])
    date = owner.add_date(**{**written, **TIMED, "application_id": typed["id"]})
    owner.change_date(date, done=True)
    owner.overview()

    refused = [
        owner.send("PUT", f"{APPLICATIONS}/{from_catalog['id']}", names),
        owner.send("PUT", f"{APPLICATIONS}/{typed['id'] + 100}", names),
        owner.send("POST", DATES, {**written, "application_id": typed["id"] + 100}),
        owner.send("PUT", f"{DATES}/{date['id'] + 100}", {**written, "done": False}),
        owner.send("POST", DATES, {**written, "date": "2027-02-29"}),
        owner.send("POST", DATES, {**written, "time": "09:30", "time_zone": f"Europe/{SECRET}"}),
        owner.send("POST", APPLICATIONS, {**names, "program_id": site.programs[1]}),
        owner.send("GET", APPLICATIONS, headers={}),
    ]
    owner.set_package("free")
    refused += [owner.send("POST", APPLICATIONS, names), owner.send("POST", DATES, written)]
    assert [answer.status_code for answer in refused] == [409, 404, 404, 404, 422, 422, 422, 401, 403, 403]
    assert [answer.text for answer in refused if SECRET in answer.text] == []
    assert owner.send("DELETE", f"{APPLICATIONS}/{typed['id']}").status_code == 200

    assert set(site.app.held) == {0}, "a connection was still held as a response ended"
    logged = " ".join(f"{record.getMessage()} {vars(record)}" for record in caplog.records)
    logged += "".join(capfd.readouterr())
    private = [SECRET, "Synthetic Informatică", "synthetic_owner", "eyJ"]
    assert [value for value in private if value in logged] == []

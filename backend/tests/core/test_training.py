"""The CV in the training (APPLY-4 part 1).

Contract: "Data", "API" and "Privacy" in docs/decisions/0028-cv-and-letter-training.md, on top of 0021. The parts `awards` and
`layout`: "Data" in docs/decisions/0029-cv-for-high-school-students.md.
Everything goes through the HTTP API. All texts are synthetic. Older databases: test_application_tables.py. Failures of
the database: test_internal_errors.py.
"""
import logging
from concurrent.futures import ThreadPoolExecutor, wait
from datetime import timedelta

import pytest

from app.core import security
from app.db.database import SessionLocal, StudentProfileDB
from tests.core.quiz_profile_tokens import signed_token
from tests.core.test_applications import (  # noqa: F401
    CONTROL, NOT_INCLUDED, NOT_TEXT, SECRET, SHORT, Student, _assert_now, _result, site,
)

TRAINING, CV = "/api/training", "/api/training/cv"
ENTRY = {"title": "Synthetic robot", "place": "Example club", "start": "2023", "end": "now", "details": "First line\nSecond line"}
CONTENT = {
    "contact": {"name": "Ștefania Synthetic", "email": "synthetic@example.com", "phone": "+40 700 000 000"},
    "education": [ENTRY],
    "projects": [ENTRY, {**ENTRY, "title": "Another"}],
    "activities": [ENTRY],
    "awards": [{"title": "Synthetic olympiad", "place": "Example county", "start": "2025", "details": "Second stage"}],
    "languages": [{"language": "Romanian", "level": "native"}, {"language": "English", "level": "B2"}],
    "skills": [{"name": "Soldering", "details": "In the robot"}],
}
PARTS = list(CONTENT)
LISTS = [part for part in PARTS if part != "contact"]
# Every text with its longest length; `level` is a choice.
LIMITS = [
    ("contact", "name", 200), ("contact", "email", 200), ("contact", "phone", 40),
    *((part, field, limit) for part in ("education", "projects", "activities")
      for field, limit in {"title": 200, "place": 200, "start": 40, "end": 40, "details": 1000}.items()),
    ("awards", "title", 200), ("awards", "place", 200), ("awards", "start", 40), ("awards", "details", 1000),
    ("languages", "language", 200), ("skills", "name", 200), ("skills", "details", 1000),
]
ORDER = ["education", "projects", "activities", "awards", "languages", "skills"]
LAYOUT = {"order": ORDER, "design": "modern", "color": "blue"}
OTHER_LAYOUT = {"order": ORDER[::-1], "design": "compact", "color": "graphite"}
every_part = pytest.mark.parametrize("part", PARTS)
every_text = pytest.mark.parametrize("part, field, limit", LIMITS)


def _put(student, part, content, revision=None):
    return student.send("PUT", f"{CV}/{part}", {"content": content, "revision": revision})


def _save(student, part, content=None, revision=None):
    response = _put(student, part, CONTENT[part] if content is None else content, revision)
    assert response.status_code == 200, response.text
    return response.json()


def _training(student):
    response = student.send("GET", TRAINING)
    assert response.status_code == 200, response.text
    answer = response.json()
    assert answer.pop("rephrase") is False  # off by default; when it is on: tests/llm/test_rephrase.py
    assert answer.pop("letters", {}) == {}  # test_letters.py
    assert answer.pop("recommendations", {}) == {}  # test_recommendations.py
    assert set(answer) == {"can_edit", "cv"}
    return answer


def _cv(student):
    return _training(student)["cv"]


def _with(part, **values):
    """The part's content with other values in its first entry."""
    content = CONTENT[part]
    return {**content, **values} if part == "contact" else [{**content[0], **values}, *content[1:]]


# --- Saving and reading ---


def test_a_new_account_has_no_cv(site):
    assert _training(site.owner) == {"can_edit": True, "cv": {}}


@every_part
def test_a_part_is_saved_on_its_own(site, part):
    saved = _save(site.owner, part)
    assert set(saved) == {"content", "revision", "saved_at"}
    assert saved["content"] == CONTENT[part]
    assert isinstance(saved["revision"], str) and saved["revision"]
    assert saved["saved_at"].endswith("Z")
    _assert_now(saved["saved_at"])
    assert _cv(site.owner) == {part: saved}


def test_all_parts_are_kept_beside_each_other_and_only_the_changed_one_changes(site):
    saved = {part: _save(site.owner, part) for part in PARTS}
    assert _cv(site.owner) == saved
    changed = _save(site.owner, "projects", [ENTRY], saved["projects"]["revision"])
    assert changed["content"] == [ENTRY]
    assert _cv(site.owner) == {**saved, "projects": changed}


@every_part
def test_unfinished_work_is_saved_too(site, part):
    blank = {key: "" for key in (CONTENT[part] if part == "contact" else CONTENT[part][0])}
    first = _save(site.owner, part, blank if part == "contact" else [])
    assert first["content"] == (blank if part == "contact" else [])
    # One value is enough, whichever it is.
    field = list(blank)[-1]
    unfinished = {**blank, field: CONTENT[part][field] if part == "contact" else CONTENT[part][0][field]}
    second = _save(site.owner, part, unfinished if part == "contact" else [unfinished], first["revision"])
    assert _cv(site.owner) == {part: second}


def test_the_cv_changes_nothing_else(site):
    application = site.owner.apply()
    assert site.owner.send("POST", "/api/application-documents", {
        "application_id": application["id"], "documents": [{"kind": "cv"}]}).status_code == 201
    before = site.owner.send("GET", "/api/applications").json()
    revision = _save(site.owner, "education")["revision"]
    _save(site.owner, "education", [], revision)
    assert site.owner.send("GET", "/api/applications").json() == before


# --- Revisions ---


@every_part
def test_every_save_makes_a_new_revision(site, part):
    contents = [CONTENT[part], _with(part, **{next(iter(_first(part))): "Changed"}), CONTENT[part]]
    revisions = [None]
    for content in contents:
        revisions.append(_save(site.owner, part, content, revisions[-1])["revision"])
    assert len(set(revisions)) == 4, "also when an earlier content comes back"


def _first(part):
    return CONTENT[part] if part == "contact" else CONTENT[part][0]


def test_another_revision_is_a_conflict_and_changes_nothing(site):
    other = _save(site.owner, "skills")["revision"]
    old = _save(site.owner, "education")
    new = _save(site.owner, "education", [], old["revision"])
    before = _cv(site.owner)
    for revision in (None, old["revision"], other, new["revision"] + "x", "", "x" * 1000):
        assert _put(site.owner, "education", CONTENT["education"], revision).status_code == 409, revision
        assert _cv(site.owner) == before
    _save(site.owner, "education", CONTENT["education"], new["revision"])


def test_a_part_that_the_account_no_longer_has_is_a_conflict(site):
    revision = _save(site.owner, "education")["revision"]
    assert site.owner.send("DELETE", CV).status_code == 200
    assert _put(site.owner, "education", CONTENT["education"], revision).status_code == 409
    assert _put(site.owner, "projects", CONTENT["projects"], revision).status_code == 409, "never saved"
    assert _cv(site.owner) == {}
    assert _save(site.owner, "education")["revision"] != revision


@every_part
def test_the_same_content_again_gets_the_saved_answer_whatever_revision_was_sent(site, part):
    old = _save(site.owner, part, _with(part, **{next(iter(_first(part))): "Earlier"}))["revision"]
    saved = _save(site.owner, part, CONTENT[part], old)
    for revision in (old, None, saved["revision"], "unknown"):
        assert _save(site.owner, part, CONTENT[part], revision) == saved
    assert _cv(site.owner) == {part: saved}


def test_the_same_content_is_recognised_after_its_line_breaks_were_changed(site):
    windows = [{**ENTRY, "details": "First line\r\nSecond line"}]
    saved = _save(site.owner, "education", windows)
    assert saved["content"] == [ENTRY]
    assert _save(site.owner, "education", windows, None) == saved


@pytest.mark.parametrize("before", [False, True], ids=["never-saved", "saved"])
def test_only_one_of_two_saves_from_the_same_revision_wins(site, before):
    """The second save arrives just before the first one writes, after it may have checked the revision."""
    revision = _save(site.owner, "education")["revision"] if before else None
    contents = {name: [{**ENTRY, "title": name}] for name in ("first", "second")}
    with ThreadPoolExecutor(1) as pool:
        second = []

        def interrupt(statement):
            if not second and statement.lstrip().split()[0].upper() in ("INSERT", "UPDATE", "DELETE", "REPLACE"):
                second.append(pool.submit(_put, site.owner, "education", contents["second"], revision))
                # A server that locks first lets it wait until the first save is done.
                wait(second, timeout=1)

        site.database.fail_on = interrupt
        first = _put(site.owner, "education", contents["first"], revision)
        assert second, "the first save wrote nothing"
        answers = {"first": first, "second": second[0].result(timeout=30)}
    site.database.fail_on = None

    assert sorted(answer.status_code for answer in answers.values()) == [200, 409]
    [winner] = [name for name, answer in answers.items() if answer.status_code == 200]
    assert answers[winner].json()["content"] == contents[winner]
    assert _cv(site.owner) == {"education": answers[winner].json()}


# --- Deleting ---


def test_deleting_the_cv_deletes_all_of_it_and_nothing_else(site):
    for part in PARTS:
        _save(site.owner, part, _with(part, **{next(iter(_first(part))): SECRET}))
    _save(site.owner, "layout", LAYOUT)
    theirs = _save(site.other, "education")
    application = site.owner.apply()
    for _ in range(2):  # also when there is nothing
        assert _result(site.owner.send("DELETE", CV)) == (200, {"deleted": True})
        assert _training(site.owner) == {"can_edit": True, "cv": {}}
    assert SECRET not in str(site.database.rows())
    assert _cv(site.other) == {"education": theirs}
    assert site.owner.applications() == [application]


# --- Signing in and other accounts ---


REQUESTS = [
    ("GET", TRAINING, None), ("PUT", f"{CV}/education", {"content": [{**ENTRY, "title": SECRET}], "revision": None}), ("DELETE", CV, None),
]


@pytest.mark.parametrize("kind", ["missing", "quiz profile", "refresh", "expired", "malformed", "deleted account"])
def test_every_request_needs_a_signed_in_account(site, kind):
    saved = _save(site.owner, "education")
    claims = {"user_id": site.owner.id, "profile_id": site.owner.id}
    ghost = Student(site.client, "synthetic_ghost")
    with SessionLocal() as db:
        db.delete(db.get(StudentProfileDB, ghost.id))
        db.commit()
    headers = {
        "missing": lambda: {},
        "quiz profile": lambda: _bearer(signed_token({**claims, "type": "quiz_profile"})),
        "refresh": lambda: _bearer(security.create_refresh_token(claims)),
        "expired": lambda: _bearer(security.create_access_token(claims, timedelta(minutes=-5))),
        "malformed": lambda: _bearer("not-a-jwt"),
        "deleted account": lambda: ghost.headers,
    }[kind]()
    for method, url, body in REQUESTS:
        response = site.owner.send(method, url, body, headers)
        assert response.status_code == 401, (method, url)
        assert SECRET not in response.text and "Synthetic" not in response.text
    assert _cv(site.owner) == {"education": saved}


def _bearer(token):
    return {"Authorization": f"Bearer {token}"}


def test_each_account_has_its_own_cv(site):
    mine = _save(site.owner, "education")
    assert _cv(site.other) == {}
    # The revision of another account says nothing here.
    assert _put(site.other, "education", [ENTRY, ENTRY], mine["revision"]).status_code == 409
    theirs = _save(site.other, "education", [{**ENTRY, "title": "Theirs"}])
    assert (_cv(site.owner), _cv(site.other)) == ({"education": mine}, {"education": theirs})


# --- The package ---


@pytest.mark.parametrize("package, included", [
    (None, False), ("free", False), ("decision_clarity", False), ("synthetic_unknown", False),
    ("application_prep", True), ("guided_support", True),
])
def test_the_package_decides_who_can_save(site, package, included):
    saved = _save(site.owner, "education")
    site.owner.set_package(package)
    assert _training(site.owner) == {"can_edit": included, "cv": {"education": saved}}

    answers = [
        _put(site.owner, "education", [], saved["revision"]), _put(site.owner, "skills", CONTENT["skills"]),
    ]
    if included:
        assert [answer.status_code for answer in answers] == [200, 200]
    else:
        assert [_result(answer) for answer in answers] == [(403, NOT_INCLUDED)] * 2
        assert _cv(site.owner) == {"education": saved}
    # Deleting always works.
    assert _result(site.owner.send("DELETE", CV)) == (200, {"deleted": True})
    assert _training(site.owner) == {"can_edit": included, "cv": {}}


# --- Texts ---


@pytest.mark.parametrize("text", [
    "  Ștefania și Łukasz  ", "Πτυχίο 漢字 🎸", "O'Brien & <b>Söhne</b> \"№ 1\" {{7*7}} %s", " ", "é", "e\u0301",
], ids=["spaces", "alphabets", "punctuation", "one-space", "composed", "decomposed"])
def test_texts_are_kept_exactly_as_typed(site, text):
    revisions = dict.fromkeys(PARTS)
    for part, field, limit in LIMITS:
        saved = _save(site.owner, part, _with(part, **{field: text}), revisions[part])
        revisions[part] = saved["revision"]
        assert saved["content"] == _with(part, **{field: text}), (part, field)
        assert _cv(site.owner)[part] == saved


@every_text
def test_the_longest_texts(site, part, field, limit):
    saved = _save(site.owner, part, _with(part, **{field: "ș" * limit}))
    _assert_refused(site.owner, part, _with(part, **{field: SECRET + "x" * (limit + 1 - len(SECRET))}), saved["revision"])


def test_a_line_break_from_windows_counts_as_one_character(site):
    saved = _save(site.owner, "skills", _with("skills", details="\r\n" * 1000))
    assert saved["content"] == _with("skills", details="\n" * 1000)


@pytest.mark.parametrize("level", ["", "native", "A1", "A2", "B1", "B2", "C1", "C2"])
def test_the_levels_of_a_language(site, level):
    assert _save(site.owner, "languages", _with("languages", level=level))["content"][0]["level"] == level


@pytest.mark.parametrize("part", LISTS)
def test_a_list_has_at_most_20_entries(site, part):
    saved = _save(site.owner, part, CONTENT[part][:1] * 20)
    assert len(saved["content"]) == 20
    _assert_refused(site.owner, part, CONTENT[part][:1] * 21, saved["revision"])


# --- The order and the design ---


def test_the_layout_is_kept_beside_the_texts_and_has_revisions_too(site):
    text = _save(site.owner, "education")
    first = _save(site.owner, "layout", LAYOUT)
    assert set(first) == {"content", "revision", "saved_at"}
    assert first["content"] == LAYOUT
    assert _cv(site.owner) == {"education": text, "layout": first}
    assert _put(site.owner, "layout", OTHER_LAYOUT, None).status_code == 409
    assert _put(site.owner, "layout", OTHER_LAYOUT, text["revision"]).status_code == 409
    second = _save(site.owner, "layout", OTHER_LAYOUT, first["revision"])
    assert second["revision"] != first["revision"]
    assert _save(site.owner, "layout", OTHER_LAYOUT, None) == second, "the same content again"
    assert _cv(site.owner) == {"education": text, "layout": second}
    assert _cv(site.other) == {}
    assert site.owner.send("DELETE", CV).status_code == 200
    assert _cv(site.owner) == {}
    assert _put(site.owner, "layout", LAYOUT, second["revision"]).status_code == 409


@pytest.mark.parametrize("field, values", [
    ("design", ["modern", "classic", "compact"]), ("color", ["blue", "navy", "green", "burgundy", "graphite"]),
    ("order", [ORDER[index:] + ORDER[:index] for index in range(len(ORDER))]),
], ids=["design", "color", "order"])
def test_every_choice_of_the_layout(site, field, values):
    revision = None
    for value in values:
        saved = _save(site.owner, "layout", {**LAYOUT, field: value}, revision)
        assert _cv(site.owner)["layout"]["content"] == {**LAYOUT, field: value}
        revision = saved["revision"]


@pytest.mark.parametrize("field, value", [
    *((field, value) for field in ("design", "color") for value in ("", "Modern", "Blue", "modern ", "#1d5fa8", SECRET, *NOT_TEXT)),
    ("design", "blue"), ("color", "modern"),
    ("order", ORDER[:-1]), ("order", []), ("order", [*ORDER, "skills"]), ("order", [*ORDER[:-1], "education"]),
    ("order", [*ORDER[:-1], "contact"]), ("order", [*ORDER, "contact"]), ("order", [*ORDER[:-1], "Skills"]), ("order", [*ORDER[:-1], SECRET]),
    ("order", [*ORDER[:-1], None]), ("order", [*ORDER[:-1], ["skills"]]), ("order", ",".join(ORDER)), ("order", {part: 1 for part in ORDER}),
    *(("order", value) for value in NOT_TEXT),
], **SHORT)
def test_another_order_design_or_color_is_refused(site, field, value):
    saved = _save(site.owner, "layout", LAYOUT)
    _assert_refused(site.owner, "layout", {**LAYOUT, field: value}, saved["revision"])


def test_a_layout_has_its_three_values_and_nothing_else(site):
    for field in LAYOUT:
        _assert_refused(site.owner, "layout", {key: value for key, value in LAYOUT.items() if key != field})
    for extra in ("title", "font", "photo", "synthetic"):
        _assert_refused(site.owner, "layout", {**LAYOUT, extra: SECRET})
    for content in (None, SECRET, 1, True, {}, [], [LAYOUT], *CONTENT.values()):
        _assert_refused(site.owner, "layout", content)
    for part in PARTS:
        _assert_refused(site.owner, part, LAYOUT)


def test_the_new_parts_need_the_package_too_but_stay_readable(site):
    saved = {"awards": _save(site.owner, "awards"), "layout": _save(site.owner, "layout", LAYOUT)}
    site.owner.set_package("decision_clarity")
    for part, content in {"awards": [], "layout": OTHER_LAYOUT}.items():
        assert _result(_put(site.owner, part, content, saved[part]["revision"])) == (403, NOT_INCLUDED)
    assert _training(site.owner) == {"can_edit": False, "cv": saved}


def test_an_award_has_no_end(site):
    _assert_refused(site.owner, "awards", _with("awards", end="2026"))


# --- Refused ---


def _assert_refused(student, part, content, revision=None):
    before = _cv(student)
    response = _put(student, part, content, revision)
    assert response.status_code == 422, (part, response.text)
    assert SECRET not in response.text
    assert _cv(student) == before


@every_text
def test_other_values_and_control_characters_are_refused(site, part, field, limit):
    texts = [*CONTROL, f"{SECRET}\rx", f"{SECRET}\ud800", *([] if field == "details" else [f"{SECRET}\nx", f"{SECRET}\r\nx"])]
    for value in [*texts, *NOT_TEXT]:
        _assert_refused(site.owner, part, _with(part, **{field: value}))


@pytest.mark.parametrize("level", ["b2", "C3", "Native", "B2 ", SECRET, *NOT_TEXT], **SHORT)
def test_other_levels_are_refused(site, level):
    _assert_refused(site.owner, "languages", _with("languages", level=level))


@every_part
def test_every_value_must_be_there_and_no_other(site, part):
    for field in _first(part):
        without = {key: value for key, value in _first(part).items() if key != field}
        _assert_refused(site.owner, part, without if part == "contact" else [without])
    never_asked = ("birth_date", "photo", "address", "identity_number")
    for extra in (*never_asked, "id", "source", "kind", "name" if "name" not in _first(part) else "title", "synthetic"):
        _assert_refused(site.owner, part, _with(part, **{extra: SECRET}))


@every_part
def test_content_of_another_kind_is_refused(site, part):
    others = [None, SECRET, 1, True, {}, [None], [SECRET], [[]], [{}], *(CONTENT[other] for other in PARTS)]
    for content in others:
        if content in (CONTENT[part], *([CONTENT["education"], CONTENT["projects"]] if part in ("education", "projects", "activities") else [])):
            continue
        _assert_refused(site.owner, part, content)
    _assert_refused(site.owner, part, [] if part == "contact" else _first(part))


@pytest.mark.parametrize("body", [
    {}, {"content": []}, {"revision": None}, {"content": [], "revision": 1}, {"content": [], "revision": True},
    {"content": [], "revision": [SECRET]}, {"content": [], "revision": None, "part": "education"},
    {"content": [], "revision": None, "saved_at": SECRET}, {"content": [], "revision": None, "synthetic": SECRET}, [], SECRET,
], **SHORT)
def test_a_save_has_a_content_and_a_revision_and_nothing_else(site, body):
    response = site.owner.send("PUT", f"{CV}/education", body)
    assert response.status_code == 422, response.text
    assert SECRET not in response.text
    assert _cv(site.owner) == {}


@pytest.mark.parametrize("part", ["photo", "birth_date", "address", "Education", "motivation", "cv", "Awards", "design", "order", SECRET])
def test_an_unknown_part_is_not_found(site, part):
    _save(site.owner, "education")
    before = _cv(site.owner)
    response = _put(site.owner, part, CONTENT["education"])
    assert response.status_code == 404
    assert SECRET not in response.text
    assert _cv(site.owner) == before


# --- Privacy ---


def test_answers_are_not_cached(site):
    owner = site.owner
    saved = _save(owner, "education")
    good = [owner.send("GET", TRAINING), _put(owner, "education", [], saved["revision"]), owner.send("DELETE", CV)]
    _save(owner, "education")
    refused = [_put(owner, "education", [], "unknown"), _put(owner, "photo", [])]
    owner.set_package("free")
    refused.append(_put(owner, "education", []))
    assert [answer.status_code for answer in (*good, *refused)] == [200, 200, 200, 409, 404, 403]
    assert [answer.headers.get("Cache-Control") for answer in good + refused] == ["no-store"] * 6


def test_what_the_student_wrote_is_never_in_errors_or_logs(site, caplog, capfd):
    caplog.set_level(logging.DEBUG)
    caplog.clear()
    capfd.readouterr()
    owner, written = site.owner, [{**ENTRY, "title": SECRET, "details": f"{SECRET} details"}]
    revision = _save(owner, "education", written)["revision"]
    assert _cv(owner)["education"]["content"] == written
    url = f"{CV}/education"
    refused = [
        _put(owner, "education", [{**written[0], "place": SECRET}], "unknown"),
        _put(owner, "photo", written),
        _put(owner, "education", [{**written[0], "photo": SECRET}], revision),
        _put(owner, "education", [{**written[0], "start": SECRET + "x" * 40}], revision),
        _put(owner, "languages", [{"language": SECRET, "level": SECRET}]),
        owner.send("PUT", url, {"content": written, "revision": revision}, headers={}),
        site.client.put(url, content=f'{{"content": "{SECRET}', headers={"Content-Type": "application/json", **owner.headers}),
    ]
    owner.set_package("free")
    refused.append(_put(owner, "education", [], revision))
    assert [answer.status_code for answer in refused] == [409, 404, 422, 422, 422, 401, 422, 403]
    assert [answer.text for answer in refused if SECRET in answer.text] == []
    assert owner.send("DELETE", CV).status_code == 200

    assert set(site.app.held) == {0}, "a connection was still held as a response ended"
    logged = " ".join(f"{record.getMessage()} {vars(record)}" for record in caplog.records)
    logged += "".join(capfd.readouterr())
    assert [value for value in (SECRET, "synthetic_owner", "eyJ") if value in logged] == []

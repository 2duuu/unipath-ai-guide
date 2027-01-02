"""How many pairs of programs a free student compares in total.

Contract: "How many times" in docs/decisions/0040-two-packages.md. The limits themselves, and the PDF's other checks, are in
test_comparison_export.py; the page is in frontend/src/pages/Compare.counted.test.tsx.
"""
from concurrent.futures import ThreadPoolExecutor, wait

import pytest
from sqlalchemy import event

from tests.core.access_contract import FREE_TIERS, PAID_TIERS
from tests.core.quiz_profile_tokens import signed_token
from tests.core.test_applications import _assert_now, _result, site  # noqa: F401
from tests.core.test_comparison_export import BAD_SNAPSHOT, NOT_FOUND, TOO_MANY, exporter  # noqa: F401
from tests.core.test_program_comparison import compared

COMPARISONS, TABLE = "/api/comparisons", "student_comparisons"
NONE_LEFT = {"detail": "There are no comparisons left"}
FIVE = [[1, number] for number in range(2, 7)]


@pytest.fixture
def owner(site):  # noqa: F811
    site.owner.set_package("free")
    site.other.set_package("free")
    return site.owner


def _compare(student, *ids):
    return student.send("POST", COMPARISONS, {"program_ids": list(ids)})


def _counted(student):
    response = student.send("GET", COMPARISONS)
    assert response.status_code == 200, response.text
    return response.json()


def _use(student, pairs):
    for pair in pairs:
        response = _compare(student, *pair)
        assert response.status_code == 200, response.text


# --- Counting ---


def test_each_pair_counts_once_in_any_order(owner):
    assert _counted(owner) == {"limit": 5, "pairs": []}
    first = {"limit": 5, "pairs": [[3, 14]]}
    for ids in ((14, 3), (14, 3), (3, 14)):
        assert _result(_compare(owner, *ids)) == (200, first)
    # The newest last, and comparing an old one again does not move it.
    both = {"limit": 5, "pairs": [[3, 14], [2, 3]]}
    assert _result(_compare(owner, 3, 2)) == (200, both)
    assert _result(_compare(owner, 3, 14)) == (200, both)
    assert _counted(owner) == both


@pytest.mark.parametrize("tier", FREE_TIERS)
def test_without_a_package_there_are_five(site, owner, tier):  # noqa: F811
    owner.set_package(tier)
    _use(owner, FIVE)
    full = {"limit": 5, "pairs": FIVE}
    assert _result(_compare(owner, 7, 1)) == (409, NONE_LEFT)
    assert _counted(owner) == full
    assert _result(_compare(owner, 2, 1)) == (200, full), "a counted pair stays open"
    # Another account has its own.
    assert _counted(site.other)["pairs"] == []
    assert _result(_compare(site.other, 7, 1)) == (200, {"limit": 5, "pairs": [[1, 7]]})


@pytest.mark.parametrize("tier", PAID_TIERS)
def test_a_package_has_no_limit_and_counts_nothing(owner, tier):
    _use(owner, FIVE[:2])
    owner.set_package(tier)
    for number in range(20, 27):
        response = _compare(owner, 1, number)
        assert (response.status_code, response.json()["limit"]) == (200, None)
    assert _counted(owner)["limit"] is None
    # After the package ends, the student goes on where it began.
    owner.set_package("free")
    assert _counted(owner) == {"limit": 5, "pairs": FIVE[:2]}
    _use(owner, FIVE)
    assert _compare(owner, 1, 20).status_code == 409


def test_deleting_the_saved_results_gives_nothing_back(owner):
    _use(owner, FIVE[:1])
    assert owner.send("DELETE", "/api/quiz/latest-results").status_code == 200
    assert _counted(owner)["pairs"] == FIVE[:1]


@pytest.mark.parametrize("moment", ["before the first writes", "before the first is stored"])
@pytest.mark.parametrize("second, answers", [((1, 6), [200, 200]), ((1, 7), [200, 409])], ids=["the same pair", "another pair"])
def test_two_requests_at_once_never_pass_the_limit(site, owner, moment, second, answers):  # noqa: F811
    _use(owner, FIVE[:4])
    others = []
    with ThreadPoolExecutor(1) as pool:
        def interrupt(*_):
            if not others:
                others.append(None)
                others[0] = pool.submit(_compare, owner, *second)
                wait(others, timeout=1)  # a server that locks first lets it wait

        def before_a_write(statement):
            if statement.lstrip().split()[0].upper() in ("INSERT", "UPDATE", "REPLACE"):
                interrupt()

        if moment == "before the first writes":
            site.database.fail_on = before_a_write
        else:
            event.listen(site.database.engine, "commit", interrupt)
        try:
            first = _compare(owner, 6, 1)
        finally:
            site.database.fail_on = None
            if moment != "before the first writes":
                event.remove(site.database.engine, "commit", interrupt)
        assert others, "the first request stored nothing"
        found = [first, others[0].result(timeout=30)]
    assert sorted(answer.status_code for answer in found) == answers
    assert len(_counted(owner)["pairs"]) == 5


# --- Who and what ---


def test_an_account_is_needed(owner):
    quiz_profile = signed_token({"user_id": owner.id, "profile_id": owner.id, "type": "quiz_profile"})
    for headers in ({}, {"Authorization": "Bearer not-a-jwt"}, {"Authorization": f"Bearer {quiz_profile}"}):
        assert owner.send("GET", COMPARISONS, None, headers).status_code == 401
        assert owner.send("POST", COMPARISONS, {"program_ids": [1, 2]}, headers).status_code == 401
    assert _counted(owner)["pairs"] == []


@pytest.mark.parametrize("ids", [[], [1], [1, 1], [1, 2, 3], ["1", "2"], [True, 2], [1.0, 2], [1, None], [1, 2**63], 1, None], ids=str)
@pytest.mark.parametrize("tier", ["free", "application_prep"])
def test_anything_but_two_different_ids_is_refused(owner, tier, ids):
    owner.set_package(tier)
    assert owner.send("POST", COMPARISONS, {"program_ids": ids}).status_code == 422
    assert _counted(owner)["pairs"] == []


@pytest.mark.parametrize("body", [{}, [], {"program_ids": [1, 2], "answers": "synthetic"}], ids=str)
def test_the_request_has_only_the_ids(owner, body):
    assert owner.send("POST", COMPARISONS, body).status_code == 422
    assert _counted(owner)["pairs"] == []


def test_answers_are_not_cached(owner):
    answers = [owner.send("GET", COMPARISONS), *(_compare(owner, 1, number) for number in range(2, 8))]
    assert [answer.status_code for answer in answers] == [200] * 6 + [409]
    assert [answer.headers.get("Cache-Control") for answer in answers] == ["no-store"] * 7


def test_only_the_account_the_two_ids_and_the_time_are_stored(site, owner):  # noqa: F811
    from app.db.database import ComparisonDB

    before = site.database.rows()
    _use(owner, [[14, 3]])
    after = site.database.rows()
    assert (before.pop(TABLE), len(after.pop(TABLE))) == ([], 1)
    assert after == before
    assert ComparisonDB.__tablename__ == TABLE
    columns = {column.name for column in ComparisonDB.__table__.columns}
    assert columns - {"id"} == {"student_profile_id", "first_program_id", "second_program_id", "created_at"}
    with site.database.engine.connect() as connection:
        [row] = connection.execute(ComparisonDB.__table__.select()).mappings()
    assert (row["student_profile_id"], row["first_program_id"], row["second_program_id"]) == (owner.id, 3, 14)
    _assert_now(str(row["created_at"]))


# --- The PDF of two programs ---


class Files:
    """A free student with results, who makes files and compares."""

    def __init__(self, exporter):  # noqa: F811
        self.exporter = exporter
        self.ids = [program["program_id"] for program in compared(exporter.results)]

    def pairs(self):
        response = self.exporter.client.get(COMPARISONS, headers=self.exporter.headers)
        assert response.status_code == 200, response.text
        return response.json()["pairs"]

    def pdf(self, *ids, **changes):
        return self.exporter.send(format="pdf", program_ids=list(ids), **changes)

    def use_all(self):
        for number in range(5):
            body = {"program_ids": [900_000, 900_001 + number]}
            assert self.exporter.client.post(COMPARISONS, json=body, headers=self.exporter.headers).status_code == 200


@pytest.fixture
def files(exporter):  # noqa: F811
    return Files(exporter)


def test_a_pdf_of_two_programs_counts_the_pair_once(files):
    first, second = files.ids[:2]
    for ids in ((first, second), (second, first)):
        assert files.pdf(*ids).status_code == 200
        assert files.pairs() == [sorted([first, second])]


def test_one_program_and_excel_never_count(files):
    files.use_all()
    counted = files.pairs()
    assert files.pdf(files.ids[0]).status_code == 200
    assert files.exporter.send().status_code == 200
    assert files.pairs() == counted


def test_a_pdf_is_refused_when_none_is_left_unless_the_pair_was_counted(files):
    first, second, third = files.ids[:3]
    assert files.pdf(first, second).status_code == 200
    for number in range(4):
        body = {"program_ids": [900_000, 900_001 + number]}
        assert files.exporter.client.post(COMPARISONS, json=body, headers=files.exporter.headers).status_code == 200
    counted = files.pairs()
    refused = files.pdf(first, third)
    assert _result(refused) == (409, NONE_LEFT)
    assert refused.headers.get("Cache-Control") == "no-store"
    assert files.pdf(second, first).status_code == 200
    assert files.pairs() == counted


@pytest.mark.parametrize("is_full", [False, True], ids=["some left", "none left"])
def test_a_pdf_counts_only_after_every_other_check(files, is_full):
    if is_full:
        files.use_all()
    counted = files.pairs()
    first, second, third = files.ids[:3]
    assert files.pdf(first, second, headers={}).status_code == 401
    assert files.pdf(first, first).status_code == 422
    assert _result(files.pdf(first, second, third)) == (403, TOO_MANY)
    assert _result(files.pdf(first, second, snapshot="not-a-jwt")) == (400, BAD_SNAPSHOT)
    assert _result(files.pdf(first, 999_999)) == (404, NOT_FOUND)
    assert files.pairs() == counted


@pytest.mark.parametrize("tier", PAID_TIERS)
def test_a_pdf_with_a_package_counts_nothing(files, tier):
    files.use_all()
    counted = files.pairs()
    files.exporter.set_tier(tier)
    assert files.pdf(*files.ids[:2]).status_code == 200
    files.exporter.set_tier("free")
    assert files.pairs() == counted

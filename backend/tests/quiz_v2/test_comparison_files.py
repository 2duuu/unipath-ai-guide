"""What happens with version 2's comparison after the quiz: its size limits, exports, saving and privacy.

Contract: docs/decisions/0019-quiz-v2-comparison.md, "Response of the full quiz", "Export",
"Latest results" and "Privacy". Version 1's own tests are in tests/core/.
"""
import json
import logging
import pytest

from app.core import security
from app.db.database import ProgramDB, SessionLocal, StudentProfileDB, UniversityDB
from tests.core.access_contract import snapshot_of
from tests.core.real_programs import deadline
from tests.core.test_program_comparison import _keys, submit_full_quiz
from tests.quiz_v2.comparison_contract import SOURCE, add_details, comparison_of, results_in
from tests.quiz_v2.helpers import add_university, ok, program

EXPORT = "/api/exports/comparison"
LATEST = "/api/quiz/latest-results"
EXPORT_KEYS = {"schema_version", "scoring_version", "format", "total", "total_unranked", "in_file", "programs"}
NOTHING = {"saved_at": None, "comparison": None, "snapshot": None}
MATHS = {"subjects": ["mathematics"]}


class Account:
    def __init__(self, client, id, username, tier="application_prep"):
        self.client = client
        with SessionLocal() as db:
            db.add(StudentProfileDB(id=id, username=username, email=f"{username}@example.com", package_tier=tier))
            db.commit()
        self.headers = {"Authorization": f"Bearer {security.create_access_token({'user_id': id})}"}

    def send(self, snapshot, program_ids=None):
        """A PDF export of the chosen programs, or else an Excel export."""
        choice = {"format": "xlsx"} if program_ids is None else {"format": "pdf", "program_ids": program_ids}
        return self.client.post(EXPORT, json={**choice, "snapshot": snapshot}, headers=self.headers)

    def export(self, snapshot, program_ids=None):
        return ok(self.send(snapshot, program_ids))

    def save(self, snapshot):
        return ok(self.client.put(LATEST, json={"snapshot": snapshot}, headers=self.headers))["saved_at"]

    def saved(self):
        return ok(self.client.get(LATEST, headers=self.headers))


@pytest.fixture
def owner(client):
    # A distinctive ID, to search for
    return Account(client, 98765, "synthetic_owner")


@pytest.fixture
def small(student):
    """Takes the quiz. Ranked 3, 2 and unranked 1, 4."""
    add_university(1, program(1), program(2, {"subjects": []}), program(3, {"subjects": ["mathematics"]}), program(4))

    def take():
        body = student.full(MATHS)
        comparison_of(body)
        return body
    return take


# --- More programs than the results show ---

UNRANKED_IDS = list(range(1, 13))
RANKED_IDS = [*range(13, 116, 2), *range(14, 116, 2)]  # the odd ones teach the student's subject


@pytest.fixture
def large(student):
    """Takes the quiz. 103 ranked and 12 unranked programs, each with every fact and a source with a long address."""
    add_university(
        1, *[program(id) for id in UNRANKED_IDS],
        *[program(id, {"subjects": ["mathematics"] if id % 2 else []}) for id in RANKED_IDS],
        name="Synthetic University of Science and Technology", website="https://example.com/", type="public")
    source = {**SOURCE, "source_url": f"https://example.test/{'admissions/' * 8}fees"}
    for id in [*UNRANKED_IDS, *RANKED_IDS]:
        add_details(id, {
            "language_level": "B2", "tuition_eur": {"eu_eea": 1000}, "living_costs_eur": 5000, "entrance_exam": True,
            "state_funded": True, "scholarship": True, "dorm": True, "theory_practice": "balanced",
            "class_size": "small", "length_semesters": 7, "city": "Synthetic City by the River", "teaching_language": "English",
            "application_deadlines": [deadline(opens="2027-01-15", **{"if": "housing"})] * 6,
            "semester_fee_eur": {"amount": 365.1, "includes_ticket": True}, "places": {"count": 500, "selection": True},
            "bac_profiles": {"accepted": ["real", "uman"], "theoretical_only": True},
            "extra_language": {"language": "de", "level": "A2"}}, **source)

    def take():
        body = student.full(MATHS)
        assert body["total"] == {"ranked": 103, "unranked": 12}
        comparison_of(body)
        return body
    return take


def _ids(programs):
    return [found["program_id"] for found in programs]


def test_the_snapshot_holds_100_ranked_and_the_shown_unranked_programs(large):
    large = large()
    comparison, results = large["comparison"], results_in(large["snapshot"])
    assert (comparison["total"], comparison["total_unranked"]) == (103, 12)
    assert comparison["in_file"] == {"ranked": 100, "unranked": 10}
    assert _ids(comparison["programs"]) == [*RANKED_IDS[:10], *UNRANKED_IDS[:10]]

    assert {**results, "programs": None} == {**comparison, "programs": None}
    assert _ids(results["programs"]) == [*RANKED_IDS[:100], *UNRANKED_IDS[:10]]
    assert [found["rank"] for found in results["programs"]] == [*range(1, 101), *[None] * 10]
    assert [*results["programs"][:10], *results["programs"][100:]] == comparison["programs"]


def test_the_largest_snapshot_can_be_exported_and_saved(large, owner):
    """Both requests allow at most 1,500,000 characters (0037)."""
    large = large()
    results = results_in(large["snapshot"])
    data = owner.export(large["snapshot"])
    assert set(data) == EXPORT_KEYS
    assert data == {**results, "format": "xlsx"}
    owner.save(large["snapshot"])
    saved = owner.saved()
    assert saved["comparison"] == large["comparison"]
    assert results_in(saved["snapshot"]) == results


def test_a_program_that_is_not_in_the_file_cannot_be_exported(large, owner):
    large = large()
    inside = [RANKED_IDS[99], UNRANKED_IDS[9]]
    assert _ids(owner.export(large["snapshot"], inside)["programs"]) == inside
    for outside in (RANKED_IDS[100], UNRANKED_IDS[10], 999_999):
        refused = owner.send(large["snapshot"], [inside[0], outside])
        assert (refused.status_code, refused.json()) == (404, {"detail": "Program not found in these results"})


# --- Exports ---


@pytest.mark.parametrize("chosen, expected", [
    ([4, 2, 1, 3], [3, 2, 1, 4]), ([1], [1]), ([4, 3], [3, 4])], ids=["all", "unranked", "both"])
def test_a_pdf_has_the_chosen_programs_also_unranked_ones(small, owner, chosen, expected):
    small = small()
    data = owner.export(small["snapshot"], chosen)
    assert set(data) == EXPORT_KEYS
    assert (data["schema_version"], data["scoring_version"], data["format"]) == ("2", "quiz-v2-1", "pdf")
    # The totals describe all the results, not the choice.
    assert (data["total"], data["total_unranked"], data["in_file"]) == (2, 2, {"ranked": 2, "unranked": 2})
    by_id = {found["program_id"]: found for found in small["comparison"]["programs"]}
    assert data["programs"] == [by_id[id] for id in expected]


def test_excel_has_every_program_of_the_file(small, owner):
    small = small()
    assert owner.export(small["snapshot"]) == {**small["comparison"], "format": "xlsx"}


def test_results_without_programs_can_be_exported_and_saved(student, owner):
    body = student.full(MATHS)
    comparison = comparison_of(body)
    data = owner.export(body["snapshot"])
    assert set(data) == EXPORT_KEYS
    assert (data["total"], data["total_unranked"], data["programs"]) == (0, 0, [])
    assert owner.send(body["snapshot"], [1]).status_code == 404
    owner.save(body["snapshot"])
    assert owner.saved()["comparison"] == comparison


def test_accounts_and_headers_are_as_in_version_1(small, client, owner):
    small = small()
    free = Account(client, 5000, "synthetic_free", tier="free")
    responses = [
        owner.send(small["snapshot"]), owner.send(small["snapshot"], [999]), owner.send(small["snapshot"][:-9]),
        free.send(small["snapshot"]), client.post(EXPORT, json={"format": "xlsx", "snapshot": small["snapshot"]})]
    assert [response.status_code for response in responses] == [200, 404, 400, 200, 401]
    assert [response.headers.get("Cache-Control") for response in responses[:4]] == ["no-store"] * 4


# --- Saved results ---


def _version_1(client):
    return submit_full_quiz(client, {"fields_of_interest": ["stem"]})


def test_results_of_both_versions_are_saved_and_replace_each_other(small, client, owner):
    small = small()
    first = _version_1(client)
    assert first["comparison"]["schema_version"] == "1"
    for body in (small, first, small):
        saved_at = owner.save(body["snapshot"])
        saved = owner.saved()
        assert (saved["saved_at"], saved["comparison"]) == (saved_at, body["comparison"])
        assert results_in(saved["snapshot"]) == results_in(body["snapshot"])
        assert owner.export(saved["snapshot"])["schema_version"] == body["comparison"]["schema_version"]


@pytest.mark.parametrize("version", ["0", "3", "", "quiz-v2-1", 2, None])
def test_an_unknown_schema_loads_as_nothing(small, owner, version):
    small = small()
    owner.save(snapshot_of({**results_in(small["snapshot"]), "schema_version": version}))
    assert owner.saved() == NOTHING
    owner.save(small["snapshot"])
    assert owner.saved()["comparison"] == small["comparison"]


def test_files_and_saved_results_keep_what_the_student_saw(small, owner):
    small = small()
    before = owner.export(small["snapshot"])
    owner.save(small["snapshot"])
    with SessionLocal() as db:
        db.query(ProgramDB).update({"name": "Renamed", "duration_years": 9})
        db.query(UniversityDB).update({"city": "Moved"})
        db.commit()
    add_details(1, {"dorm": True, "subjects": ["mathematics"]})
    assert owner.export(small["snapshot"]) == before
    saved = owner.saved()
    assert saved["comparison"] == small["comparison"]
    assert results_in(saved["snapshot"]) == results_in(small["snapshot"])


# --- Version 1 ---


def test_version_1_keeps_its_comparison_and_export(client, owner):
    """Regression guard, with a catalog that has version 2's data."""
    add_university(1, program(1, {"dorm": True, "tuition_eur": {"eu_eea": 1000}, "class_size": "small"}))
    body = _version_1(client)
    assert set(body["comparison"]) == {"schema_version", "scoring_version", "total", "programs"}
    [found] = body["comparison"]["programs"]
    assert set(found) == {
        "rank", "program_id", "program_name", "university_id", "university_name", "field", "match_score", "components",
        "strengths", "weaknesses", "facts", "official_url"}
    assert list(found["facts"]) == [
        "city", "degree_level", "duration_years", "teaching_language", "tuition_annual_eur", "accommodation_monthly_eur",
        "faculty", "ownership", "university_type", "theory_practice_balance"]
    assert found["facts"]["tuition_annual_eur"]["status"] == "unknown"
    assert owner.export(body["snapshot"]) == {**body["comparison"], "format": "xlsx"}


# --- Privacy ---

FREE_TEXT = "synthetic private wish"
PRIVATE_QUICK = {
    "fields": {"options": ["other"]}, "subjects": ["mathematics"], "grades": {"diploma": "ro_bac", "range": "9_9.49"},
    "budget": "up_to_10000", "languages": [{"language": "en", "level": "C2"}], "priorities": ["cost"],
}
PRIVATE_FULL = {
    "interest_text": FREE_TEXT, "study_abroad_work": "yes_abroad", "place": {"kind": "big_city"}, "citizenship": "swiss",
    "support": ["dorm"], "deal_breakers": ["over_budget"],
}
# Question IDs and answers that are not also the name of a part, fact or group
PRIVATE_TEXT = [
    FREE_TEXT, "interest_text", "ro_bac", "9_9.49", "8_8.99", "diploma", "published_level", "up_to_10000", "budget", "C2",
    "priorities", "study_abroad_work", "yes_abroad", "big_city", "citizenship", "swiss", "eu_eea", "deal_breakers",
    "mathematics", "synthetic_owner", "98765",
]
PRIVATE_KEYS = {
    "answers", "quiz_answers", "profile", "profile_id", "profile_token", "user_id", "account_id", "student_profile_id", "sub"}


@pytest.fixture
def private(student, owner):
    """A signed-in student's full quiz with an answer of every private kind."""
    add_university(1, program(1, {
        "quiz_field": "other", "subjects": ["mathematics"], "tuition_eur": {"eu_eea": 1111, "swiss": 2222},
        "living_costs_eur": 1000, "dorm": True, "city_population": 600_000, "international_placements": True,
        "language_level": "B2", "published_level": {"ro_bac": "8_8.99"}}), name="Synthetic University")

    def take():
        quick = student.quick(PRIVATE_QUICK, headers=owner.headers)
        return ok(student.submit_full(
            {**owner.headers, "X-Quiz-Profile-Token": quick["profile_token"]}, PRIVATE_FULL))
    return take


def test_the_snapshot_holds_no_answers_and_nothing_about_the_student(private):
    first, second = private(), private()
    comparison_of(first)
    assert first["profile_id"] != second["profile_id"]
    results = results_in(first["snapshot"])
    # Two students with the same answers cannot be told apart.
    assert results == results_in(second["snapshot"])
    assert _keys(results) & PRIVATE_KEYS == set()
    for shown in (results, first["comparison"]):
        text = json.dumps(shown)
        assert [value for value in PRIVATE_TEXT if value in text] == []


def test_nothing_about_the_comparison_is_logged_and_no_connection_is_held(private, owner, database, caplog, capfd):
    caplog.set_level(logging.DEBUG)
    caplog.clear()
    capfd.readouterr()
    body = private()
    snapshot = body["snapshot"]
    comparison_of(body)
    owner.export(snapshot)
    owner.export(snapshot, [1])
    assert owner.send(snapshot, [999]).status_code == 404
    assert owner.send(snapshot[:-9]).status_code == 400
    owner.save(snapshot)
    fresh = owner.saved()["snapshot"]
    assert database.engine.pool.checkedout() == 0

    logged = " ".join(f"{record.getMessage()} {vars(record)}" for record in caplog.records)
    logged += "".join(capfd.readouterr())
    values = ["eyJ", "gAAAA", snapshot[-9:], fresh[-9:], "Program 1", "Synthetic University", FREE_TEXT, "ro_bac", "swiss",
              "slightly_below", "synthetic_owner@example.com"]
    assert [value for value in values if value in logged] == []

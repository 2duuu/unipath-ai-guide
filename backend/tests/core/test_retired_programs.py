"""What a student saved about the invented programs still opens when the catalog has only real ones.

Contract: docs/decisions/0037-real-programs-in-the-catalog.md, points 1 and 3 and "Acceptance checks".
The student uses the test catalog first; then the app starts again with another one, whose IDs start at 1000.
"""
import json

import pytest

from tests.core.catalog_backend import CATALOG, BackendCopy, catalog_rows, detail, program, university, write_catalog

NEW = {
    "universities": [university(1000, "Synthetic New University", country="Netherlands")],
    "programs": [program(1000, 1000, "Synthetic New Program", degree_level="bachelor", language="English")],
    "courses": [], "admission_criteria": [],
    "program_details": [detail(1000, "quiz_field", "engineering")],
}
SAVE = """
account = client.post("/api/auth/register", json={
    "username": "synthetic_keeper", "email": "synthetic-keeper@example.com", "password": "synthetic-pass-1"}).json()
headers = {"Authorization": "Bearer " + account["access_token"]}

def ok(response):
    assert response.status_code in (200, 201), (response.request.url, response.status_code, response.text)
    return response.json()

ok(client.post("/api/user/claim-package", json={"package_tier": "application_prep"}, headers=headers))
answers = [{"question_id": "degree", "answer": "bachelor"}, {"question_id": "fields", "answer": {"options": ["computing_it"]}},
           {"question_id": "study_preference", "answer": "mix"}, {"question_id": "countries", "answer": ["RO"]}]
quick = ok(client.post("/api/submit/initial", json={"quiz_version": 2, "answers": answers}, headers=headers))
full = ok(client.post("/api/submit/extended", json={"answers": []},
                      headers={**headers, "X-Quiz-Profile-Token": quick["profile_token"]}))
ok(client.put("/api/quiz/latest-results", json={"snapshot": full["snapshot"]}, headers=headers))
ok(client.post("/api/quiz/save-attempt", headers=headers, json={
    "quiz_type": "extended", "num_questions": 4, "main_match": full["matches"][0]["university_name"],
    "score_percentage": full["matches"][0]["match_score"], "quiz_version": 2, "quiz_answers": {"degree": "bachelor"},
    "matched_universities": [match["university_name"] for match in full["matches"]]}))
application = ok(client.post("/api/applications", json={"program_id": full["matches"][0]["program_id"]}, headers=headers))
ok(client.post("/api/application-dates", headers=headers, json={
    "application_id": application["id"], "title": "Synthetic date", "date": "2027-05-01", "time": None, "time_zone": None, "note": None}))
"""
OPEN = """
login = client.post("/api/auth/login", json={"username": "synthetic_keeper", "password": "synthetic-pass-1"}).json()
headers = {"Authorization": "Bearer " + login["access_token"]}

def get(path):
    response = client.get(path, headers=headers)
    assert response.status_code == 200, (path, response.status_code, response.text)
    return response.json()

result = {path: get(path) for path in ("/api/quiz/latest-results", "/api/applications", "/api/quiz/results", "/api/quiz/attempts",
                                       "/api/training", "/api/costs")}
latest = result["/api/quiz/latest-results"]
latest["comparison"] and latest["comparison"].pop("access")
exported = client.post("/api/exports/comparison", json={"format": "xlsx", "snapshot": latest.pop("snapshot")}, headers=headers)
assert exported.status_code == 200, exported.text
result["exported"] = exported.json()["programs"]
"""
EXPLAIN = OPEN + """
from app.db.database import QuizResultDB, SessionLocal
with SessionLocal() as db:
    ids = [id for (id,) in db.query(QuizResultDB.id).order_by(QuizResultDB.id)]
assert ids
result = []
for id in ids:
    explained = client.post("/api/llm/explain-results", json={"quiz_result_id": id}, headers=headers)
    result.append([explained.status_code, explained.text])
"""


@pytest.fixture(scope="module")
def opened(tmp_path_factory):
    """The backend after the change, what the student sees before it, and what after it."""
    copy = BackendCopy(tmp_path_factory.mktemp("retired"))
    copy.catalog.write_bytes(CATALOG.read_bytes())
    before = copy.start_ok(SAVE + OPEN)
    write_catalog(copy.catalog, NEW)
    after = copy.start_ok(OPEN)
    assert catalog_rows(copy.database) == catalog_rows(copy.catalog)  # the invented programs are gone
    return copy, before, after


@pytest.mark.parametrize("path", [
    "/api/quiz/latest-results", "/api/applications", "/api/quiz/results", "/api/quiz/attempts", "/api/training", "exported"])
def test_everything_saved_opens_unchanged(opened, path):
    _, before, after = opened
    assert before[path]
    assert after[path] == before[path]


def test_a_saved_program_never_becomes_a_new_one(opened):
    _, _, after = opened
    [application] = after["/api/applications"]["applications"]
    saved = {found["program_id"] for found in after["/api/quiz/latest-results"]["comparison"]["programs"]} | {application["program_id"]}
    assert max(saved) < 1000
    assert "Synthetic New" not in json.dumps(after["/api/applications"]) + json.dumps(after["/api/quiz/latest-results"])


def test_the_application_can_still_be_changed_and_deleted(opened):
    copy, _, _ = opened
    result = copy.start_ok(OPEN + """
[application] = result["/api/applications"]["applications"]
added = client.post("/api/application-dates", headers=headers, json={
    "application_id": application["id"], "title": "Another date", "date": "2027-06-01", "time": None, "time_zone": None, "note": None})
result = [added.status_code, client.delete(f"/api/application-dates/{added.json().get('id')}", headers=headers).status_code]
""")
    assert result == [201, 200]


def test_an_explanation_of_the_saved_quiz_does_not_fail(opened):
    copy, _, _ = opened
    explained = copy.start_ok(EXPLAIN)
    assert explained and all(status == 200 for status, _ in explained), explained

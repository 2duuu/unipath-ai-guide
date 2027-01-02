"""The site's one list of services against the server's access rules, and the package names on invoices
(docs/decisions/0026-one-list-of-services.md, with 0028-cv-and-letter-training.md and 0036-cost-calculator.md and 0040-two-packages.md)."""
import json
from pathlib import Path

import pytest

from app.core.packages import PackageFeature, PackageTier, get_package_features, has_feature_access
from app.core.security import create_access_token
from app.db.database import InvoiceDB, SessionLocal, StudentProfileDB
from tests.core.synthetic_backend import ObservedApp, temporary_database

LIST = Path(__file__).resolve().parents[3] / "frontend" / "src" / "lib" / "services.json"
RECORDS = [
    ("quiz", "free", "available", "/quiz"),
    ("compare", "free", "available", "/compare"),
    ("cost_calculator", "free", "available", "/cost-calculator"),
    ("ai_chat", "application_prep", "coming_soon", None),
    ("applications", "application_prep", "available", "/applications"),
    ("documents", "application_prep", "available", "/documents"),
    ("cv_letters", "application_prep", "available", "/cv-and-letter-training"),
    ("counselling", "guided_support", "coming_soon", None),
]
# The features that stand for a service.
# "document_checks" is a person's review, which is part of counselling, not the checklist of `documents`.
RULES = [
    ("quiz", "basic_quiz"), ("compare", "advanced_ai_comparisons"), ("compare", "comparison_export"), ("cost_calculator", "cost_calculator"), ("ai_chat", "unlimited_ai_chat"),
    ("applications", "deadline_timeline"), ("documents", "deadline_timeline"),
    ("cv_letters", "cv_training"), ("cv_letters", "motivation_letter_training"),
    ("counselling", "video_counseling"), ("counselling", "human_guidance"), ("counselling", "document_checks"),
    ("counselling", "peer_insights"),
]
NAMES = {
    "free": "Free",
    "application_prep": "Prepare to Apply",
    "guided_support": "Apply with Support",
}
TIERS = list(PackageTier)  # from the lowest to the highest


def _services():
    assert LIST.is_file(), "frontend/src/lib/services.json does not exist"
    return json.loads(LIST.read_text(encoding="utf-8"))


def _tiers_from(package):
    return TIERS[TIERS.index(PackageTier(package)):]


def test_the_list_has_the_records_of_the_contract_in_its_order():
    assert _services() == [dict(zip(("id", "package", "status", "path"), record)) for record in RECORDS]


@pytest.mark.parametrize("service, feature", RULES)
def test_a_service_is_in_the_packages_that_the_server_allows(service, feature):
    [package] = [each["package"] for each in _services() if each["id"] == service]
    allowed = [tier for tier in TIERS if has_feature_access(tier, PackageFeature(feature))]
    assert allowed == _tiers_from(package)


@pytest.fixture
def site(tmp_path):
    with temporary_database(tmp_path / "services.db") as database:
        yield ObservedApp(database).client()


def _student(tier="free"):
    """A synthetic student with this package, and the headers of their requests."""
    with SessionLocal() as db:
        profile = StudentProfileDB(
            username=f"synthetic_{tier}", email=f"{tier}@example.com", name="Synthetic", package_tier=tier)
        db.add(profile)
        db.commit()
        return profile.id, {"Authorization": f"Bearer {create_access_token({'user_id': profile.id})}"}


@pytest.mark.parametrize("tier", TIERS)
def test_the_api_opens_applications_and_documents_as_the_list_says(site, tier):
    packages = {each["package"] for each in _services() if each["id"] in ("applications", "documents")}
    assert len(packages) == 1
    _, headers = _student(tier.value)
    response = site.get("/api/applications", headers=headers)
    assert response.status_code == 200, response.text
    assert response.json()["can_edit"] is (tier in _tiers_from(packages.pop()))


# --- Names on invoices ---


@pytest.mark.parametrize("tier", NAMES)
def test_a_new_invoice_has_the_name_of_the_package(site, tier):
    # The API accepts "Apply with Support" too, although the site does not offer it yet.
    student, headers = _student("application_prep" if tier == "free" else "free")
    claimed = site.post("/api/user/claim-package", json={"package_tier": tier}, headers=headers)
    assert claimed.status_code == 200, claimed.text
    assert claimed.json()["package_name"] == NAMES[tier]
    assert claimed.json()["package_tier"] == tier
    [invoice] = site.get("/api/user/invoices", headers=headers).json()["invoices"]
    assert (invoice["package"], invoice["package_tier"]) == (NAMES[tier], tier)
    with SessionLocal() as db:
        assert [row.package_name for row in db.query(InvoiceDB).filter_by(student_profile_id=student)] == [NAMES[tier]]


@pytest.mark.parametrize("old_tier, old_name, claimed", [
    ("decision_clarity", "Decision & Clarity", "application_prep"), ("decision_clarity", "Choose Confidently", "application_prep"),
    ("application_prep", "Application Prep", "application_prep"), ("guided_support", "Guided Support", "guided_support"),
])
def test_an_earlier_invoice_keeps_its_name_after_a_new_claim(site, old_tier, old_name, claimed):
    student, headers = _student("decision_clarity" if old_tier == "decision_clarity" else "free")
    with SessionLocal() as db:
        db.add(InvoiceDB(
            student_profile_id=student, invoice_number="INV-20260102-1234", package_tier=old_tier, package_name=old_name,
            amount=1, currency="EUR", status="paid", created_at="2026-01-02T03:04:05"))
        db.commit()

    def invoices():
        response = site.get("/api/user/invoices", headers=headers)
        assert response.status_code == 200, response.text
        return [(invoice["package"], invoice["package_tier"]) for invoice in response.json()["invoices"]]

    assert invoices() == [(old_name, old_tier)]
    assert site.post("/api/user/claim-package", json={"package_tier": claimed}, headers=headers).status_code == 200
    assert invoices() == [(NAMES[claimed], claimed), (old_name, old_tier)]


# --- The features of each package. Explanations are free since docs/decisions/0028-free-explanations.md ---


def test_what_each_package_adds_on_the_server():
    added, before = {}, set()
    for tier in TIERS:
        features = {feature.value for feature in get_package_features(tier)}
        assert before <= features, "a package includes the lower ones"
        added[tier.value], before = features - before, features
    assert added == {
        "free": {
            "basic_quiz", "university_recommendations", "ranked_recommendations", "advanced_ai_comparisons", "tradeoff_analysis",
            "requirements_fit_check", "pdf_summary", "comparison_export", "cost_calculator"},
        "application_prep": {
            "unlimited_ai_chat", "application_strategy", "deadline_timeline", "motivation_letter_training", "cv_training", "ai_feedback"},
        "guided_support": {
            "video_counseling", "human_guidance", "document_checks", "submission_prep", "deadline_tracking", "peer_insights"},
    }

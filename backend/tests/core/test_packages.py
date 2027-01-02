"""Package tiers and features: no admission-prediction feature, deterministic output."""
import pytest
from fastapi.testclient import TestClient

from app.core.packages import (
    PACKAGE_FEATURES,
    PackageFeature,
    PackageTier,
    get_package_features,
    has_feature_access,
)
from app.db.database import SessionLocal, StudentProfileDB
from tests.core.access_contract import FREE_TIERS, PAID_TIERS, sign_in
from tests.core.synthetic_backend import ObservedApp, temporary_database


def test_no_feature_promises_admission_probability():
    values = {f.value for f in PackageFeature}
    assert not any("admission" in v or "probability" in v for v in values)
    assert not hasattr(PackageFeature, "ADMISSION_PROBABILITY")


def test_requirements_fit_check_replaces_it_in_every_package():
    assert PackageFeature.REQUIREMENTS_FIT_CHECK.value == "requirements_fit_check"
    for tier in PackageTier:
        assert has_feature_access(tier, PackageFeature.REQUIREMENTS_FIT_CHECK)


@pytest.mark.parametrize("tier", list(PackageTier))
def test_get_package_features_is_deterministic_and_sorted(tier):
    features = [f.value for f in get_package_features(tier)]
    assert features == sorted(features)
    assert set(features) == {f.value for f in PACKAGE_FEATURES[tier]}


def test_the_packages_are_free_and_two_more():
    assert [tier.value for tier in PackageTier] == ["free", "application_prep", "guided_support"]


# --- An account with the package that is gone, or with one that never was (docs/decisions/0040-two-packages.md) ---

FREE_FEATURES = sorted([
    "basic_quiz", "university_recommendations", "ranked_recommendations", "advanced_ai_comparisons", "tradeoff_analysis",
    "requirements_fit_check", "pdf_summary", "comparison_export", "cost_calculator",
])
INFO, CLAIM, INVOICES = "/api/user/package-info", "/api/user/claim-package", "/api/user/invoices"


@pytest.fixture
def site(tmp_path):
    with temporary_database(tmp_path / "packages.db") as database:
        # A crash is an answer with status 500, as for a real student.
        yield TestClient(ObservedApp(database), raise_server_exceptions=False)


def _stored_tiers():
    with SessionLocal() as db:
        return [tier for (tier,) in db.query(StudentProfileDB.package_tier)]


@pytest.mark.parametrize("stored", FREE_TIERS)
def test_an_account_without_a_package_of_today_is_free(site, stored):
    account = sign_in(stored)
    response = site.get(INFO, headers=account)
    assert response.status_code == 200, response.text
    assert (response.json()["package_tier"], response.json()["features"]) == ("free", FREE_FEATURES)
    assert _stored_tiers() == [stored], "nothing is changed in the database"


@pytest.mark.parametrize("stored", FREE_TIERS)
@pytest.mark.parametrize("tier", PAID_TIERS)
def test_such_an_account_can_claim_a_package(site, stored, tier):
    account = sign_in(stored)
    claimed = site.post(CLAIM, json={"package_tier": tier}, headers=account)
    assert claimed.status_code == 200, claimed.text
    assert site.get(INFO, headers=account).json()["package_tier"] == tier


@pytest.mark.parametrize("stored", FREE_TIERS)
def test_such_an_account_already_has_free(site, stored):
    account = sign_in(stored)
    response = site.post(CLAIM, json={"package_tier": "free"}, headers=account)
    assert (response.status_code, response.json()) == (400, {"detail": "You already have this package"})


@pytest.mark.parametrize("stored", ["free", "decision_clarity", "application_prep"])
def test_the_package_that_is_gone_cannot_be_claimed(site, stored):
    account = sign_in(stored)
    for tier in ("decision_clarity", "synthetic_unknown"):
        response = site.post(CLAIM, json={"package_tier": tier}, headers=account)
        assert (response.status_code, response.json()) == (400, {"detail": "Invalid package tier"}), tier
    assert _stored_tiers() == [stored]
    assert site.get(INVOICES, headers=account).json() == {"invoices": []}

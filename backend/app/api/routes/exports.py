"""Data for the paid PDF and Excel exports. Contract: docs/contracts.md."""
from fastapi import APIRouter, Depends, HTTPException, Response

from app.api.dependencies import NO_STORE, get_account_id
from app.api.schemas import ComparisonExportRequest
from app.core.packages import PackageFeature, PackageTier, has_feature_access
from app.core.security import verify_results_snapshot
from app.db.database import SessionLocal, StudentProfileDB

router = APIRouter()


def _package_of(account_id: int) -> PackageTier:
    """The account's package now; an unrecognised one counts as free."""
    db = SessionLocal()
    try:
        tier = db.query(StudentProfileDB.package_tier).filter(StudentProfileDB.id == account_id).scalar()
    finally:
        db.close()
    try:
        return PackageTier(tier or PackageTier.FREE)
    except ValueError:
        return PackageTier.FREE


@router.post("/api/exports/comparison")
def export_comparison(
    request: ComparisonExportRequest, response: Response, account_id: int = Depends(get_account_id)
):
    """Return the signed results as export data, if the account's package includes exports."""
    if not has_feature_access(_package_of(account_id), PackageFeature.COMPARISON_EXPORT):
        raise HTTPException(403, "Your package does not include this feature", headers=NO_STORE)

    results = verify_results_snapshot(request.snapshot)
    if results is None:
        raise HTTPException(400, "These results are invalid or have expired", headers=NO_STORE)

    programs = results["programs"]
    total = len(programs)
    if request.program_ids is not None:
        chosen = set(request.program_ids)
        programs = [program for program in programs if program["program_id"] in chosen]
        if len(programs) != len(chosen):
            raise HTTPException(404, "Program not found in these results", headers=NO_STORE)

    response.headers.update(NO_STORE)
    return {
        "schema_version": results["schema_version"],
        "scoring_version": results["scoring_version"],
        "format": request.format,
        "total": total,
        "programs": programs,
    }

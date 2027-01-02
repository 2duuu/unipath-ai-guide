"""Data for the PDF and Excel exports. Contract: docs/contracts.md."""
from fastapi import APIRouter, Depends, HTTPException, Response

from app.api.dependencies import NO_STORE, get_account_id, package_of
from app.api.routes.comparisons import count_comparison
from app.api.routes.training import Database
from app.api.schemas import ComparisonExportRequest
from app.core.packages import COMPARISON_LIMITS
from app.core.security import verify_results_snapshot

router = APIRouter()


@router.post("/api/exports/comparison")
def export_comparison(
    request: ComparisonExportRequest, response: Response, db: Database, account_id: int = Depends(get_account_id)
):
    """Return the results in a snapshot as export data, for any signed-in student."""
    # Only the PDF of a free student has a limit (docs/decisions/0040-two-packages.md).
    limits = COMPARISON_LIMITS[package_of(account_id)]
    in_pdf = request.program_ids or []
    if limits["in_total"] is not None and len(in_pdf) > limits["at_once"]:
        raise HTTPException(403, "Your package does not include this many programs", headers=NO_STORE)

    results = verify_results_snapshot(request.snapshot)
    if results is None:
        raise HTTPException(400, "These results are invalid or have expired", headers=NO_STORE)

    programs = results["programs"]
    if request.program_ids is not None:
        chosen = set(request.program_ids)
        programs = [program for program in programs if program["program_id"] in chosen]
        if len(programs) != len(chosen):
            raise HTTPException(404, "Program not found in these results", headers=NO_STORE)

    if limits["in_total"] is not None and len(in_pdf) > 1:
        count_comparison(db, account_id, in_pdf, limits["in_total"])
    response.headers.update(NO_STORE)
    # Version 1's snapshots have no total, because they hold every program.
    return {"total": len(results["programs"]), **results, "format": request.format, "programs": programs}

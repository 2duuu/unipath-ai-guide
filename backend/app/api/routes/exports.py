"""Data for the PDF and Excel exports. Contract: docs/contracts.md."""
from fastapi import APIRouter, Depends, HTTPException, Response

from app.api.dependencies import NO_STORE, get_account_id, package_of
from app.api.schemas import ComparisonExportRequest
from app.core.packages import COMPARED_AT_ONCE, PackageTier
from app.core.security import verify_results_snapshot

router = APIRouter()


@router.post("/api/exports/comparison")
def export_comparison(
    request: ComparisonExportRequest, response: Response, account_id: int = Depends(get_account_id)
):
    """Return the results in a snapshot as export data, for any signed-in student."""
    # Only the PDF of a free student has a limit (docs/decisions/0040-two-packages.md).
    if (
        len(request.program_ids or []) > COMPARED_AT_ONCE[PackageTier.FREE]
        and package_of(account_id) == PackageTier.FREE
    ):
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

    response.headers.update(NO_STORE)
    # Version 1's snapshots have no total, because they hold every program.
    return {"total": len(results["programs"]), **results, "format": request.format, "programs": programs}

"""Data for the PDF and Excel exports. Contract: docs/contracts.md."""
from fastapi import APIRouter, Depends, HTTPException, Response

from app.api.dependencies import NO_STORE, get_account_id
from app.api.schemas import ComparisonExportRequest
from app.core.security import verify_results_snapshot

router = APIRouter()


@router.post("/api/exports/comparison", dependencies=[Depends(get_account_id)])
def export_comparison(request: ComparisonExportRequest, response: Response):
    """Return the results in a snapshot as export data, for any signed-in student."""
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

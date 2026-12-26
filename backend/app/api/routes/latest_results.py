"""The comparison that an account keeps after the full quiz. Contract: docs/contracts.md."""
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy.exc import IntegrityError

from app.api.dependencies import NO_STORE, get_account_id, has_full_comparison
from app.api.routes.quiz import shown_comparison
from app.api.schemas import SaveResultsRequest
from app.core.security import create_results_snapshot, verify_results_snapshot
from app.db.database import LatestResultsDB, SessionLocal
from app.matching.comparison import SCHEMA_VERSION
from app.quiz.v2.comparison import SCHEMA_VERSION as V2_SCHEMA_VERSION

router = APIRouter()
URL = "/api/quiz/latest-results"


@router.put(URL)
def save_latest_results(
    request: SaveResultsRequest, response: Response, account_id: int = Depends(get_account_id)
):
    """Keep results that this server made, in place of the account's earlier ones."""
    results = verify_results_snapshot(request.snapshot)
    if results is None:
        raise HTTPException(400, "These results are invalid or have expired", headers=NO_STORE)
    saved_at = f"{datetime.utcnow().isoformat()}Z"
    db = SessionLocal()
    try:
        try:
            db.merge(LatestResultsDB(student_profile_id=account_id, results=results, saved_at=saved_at))
            db.commit()
        except IntegrityError:  # another device saved this account's first results at the same moment
            db.rollback()
            db.merge(LatestResultsDB(student_profile_id=account_id, results=results, saved_at=saved_at))
            db.commit()
    finally:
        db.close()
    response.headers.update(NO_STORE)
    return {"saved_at": saved_at, "comparison": shown_comparison(results, has_full_comparison(account_id))}


@router.get(URL)
def load_latest_results(response: Response, account_id: int = Depends(get_account_id)):
    """The account's results with a new snapshot, so that downloads work later too."""
    db = SessionLocal()
    try:
        saved = db.get(LatestResultsDB, account_id)
    finally:
        db.close()
    response.headers.update(NO_STORE)
    if saved is None or saved.results.get("schema_version") not in (SCHEMA_VERSION, V2_SCHEMA_VERSION):
        return {"saved_at": None, "comparison": None, "snapshot": None}
    return {
        "saved_at": saved.saved_at,
        "comparison": shown_comparison(saved.results, has_full_comparison(account_id)),
        "snapshot": create_results_snapshot(saved.results),
    }


@router.delete(URL)
def delete_latest_results(response: Response, account_id: int = Depends(get_account_id)):
    db = SessionLocal()
    try:
        deleted = db.query(LatestResultsDB).filter(LatestResultsDB.student_profile_id == account_id).delete()
        db.commit()
    finally:
        db.close()
    response.headers.update(NO_STORE)
    return {"deleted": deleted > 0}

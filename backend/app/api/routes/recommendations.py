"""Help with the recommendation letter of each application. Contract: docs/decisions/0034-recommendation-letter.md"""
from typing import Any

from fastapi import APIRouter, Body, Depends

from app.api.dependencies import get_account_id
from app.api.routes.applications import EntryId, own_entry
from app.api.routes.training import Database, checked_part, get_writer_id, save_part
from app.api.training_schemas import RECOMMENDATION_PARTS
from app.db.database import ApplicationDB, RecommendationPartDB

router = APIRouter()
RECOMMENDATION = "/api/training/recommendations/{application_id}"


@router.put(f"{RECOMMENDATION}/{{part}}")
def save_recommendation_part(
    application_id: EntryId, part: str, db: Database, body: Any = Body(), account_id: int = Depends(get_writer_id),
):
    own_entry(db, ApplicationDB, application_id, account_id)
    request = checked_part(RECOMMENDATION_PARTS, part, body)
    own = {"student_profile_id": account_id, "application_id": application_id, "part": part}
    return save_part(db, RecommendationPartDB, own, request["content"], request["revision"])


@router.delete(RECOMMENDATION)
def delete_recommendation(application_id: EntryId, db: Database, account_id: int = Depends(get_account_id)):
    own_entry(db, ApplicationDB, application_id, account_id)
    db.query(RecommendationPartDB).filter_by(application_id=application_id).delete()
    db.commit()
    return {"deleted": True}

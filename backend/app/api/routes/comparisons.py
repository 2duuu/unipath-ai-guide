"""The pairs of programs that a free student compared. Contract: "How many times" in docs/decisions/0040-two-packages.md"""
from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import func, insert, literal, select
from sqlalchemy.exc import IntegrityError

from app.api.dependencies import NO_STORE, get_account_id, package_of
from app.api.routes.costs import wait_for_others
from app.api.routes.training import Database
from app.api.schemas import CompareRequest
from app.core.packages import COMPARISON_LIMITS
from app.db.database import ComparisonDB

router = APIRouter()
URL = "/api/comparisons"


def _pairs(db: Database, account_id: int) -> list[list[int]]:
    rows = db.query(ComparisonDB).filter(ComparisonDB.student_profile_id == account_id).order_by(ComparisonDB.id)
    return [[row.first_program_id, row.second_program_id] for row in rows]


def _answer(db: Database, account_id: int, limit: int | None) -> dict:
    return {"limit": limit, "pairs": _pairs(db, account_id)}


def count_comparison(db: Database, account_id: int, program_ids: list[int], limit: int) -> None:
    """Counts a pair once. 409 if it is a new one and none is left."""
    pair = sorted(program_ids)
    mine = ComparisonDB.student_profile_id == account_id
    values = {
        "student_profile_id": account_id, "first_program_id": pair[0], "second_program_id": pair[1],
        "created_at": f"{datetime.utcnow().isoformat()}Z",
    }
    wait_for_others(db, account_id)
    # Counted in the statement that adds it, for SQLite
    row = select(*(literal(value, getattr(ComparisonDB, name).type) for name, value in values.items())).where(
        select(func.count()).select_from(ComparisonDB).where(mine).scalar_subquery() < limit
    )
    try:
        db.execute(insert(ComparisonDB).from_select(list(values), row))
        db.commit()
    except IntegrityError:  # it was counted before
        db.rollback()
    if pair not in _pairs(db, account_id):
        raise HTTPException(409, "There are no comparisons left", headers=NO_STORE)


@router.get(URL)
def get_comparisons(response: Response, db: Database, account_id: int = Depends(get_account_id)):
    response.headers.update(NO_STORE)
    return _answer(db, account_id, COMPARISON_LIMITS[package_of(account_id)]["in_total"])


@router.post(URL)
def add_comparison(
    request: CompareRequest, response: Response, db: Database, account_id: int = Depends(get_account_id)
):
    limit = COMPARISON_LIMITS[package_of(account_id)]["in_total"]
    if limit is not None:
        count_comparison(db, account_id, request.program_ids, limit)
    response.headers.update(NO_STORE)
    return _answer(db, account_id, limit)

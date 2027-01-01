"""The student's estimates in the cost calculator. Contract: "API" in docs/decisions/0036-cost-calculator.md"""
from datetime import datetime
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, HTTPException, Path
from sqlalchemy import func, insert, literal, select, update
from sqlalchemy.exc import IntegrityError

from app.api.application_schemas import MAX_ID
from app.api.cost_schemas import ChangedEstimate, EstimateContent, NewEstimate, NewExport
from app.api.dependencies import NO_STORE, get_account_id, package_of
from app.api.routes.training import Database, new_version
from app.core.packages import COST_LIMITS, PackageFeature, has_feature_access
from app.costs.rates import latest_rates
from app.costs.records import sample_costs
from app.db.database import CostEstimateDB, CostExportDB, StudentProfileDB

router = APIRouter()
ESTIMATES = "/api/costs/estimates"
EstimateId = Annotated[int, Path(ge=1, le=MAX_ID)]


def _can_edit(account_id: int) -> bool:
    return has_feature_access(package_of(account_id), PackageFeature.COST_CALCULATOR)


def get_editor_id(account_id: int = Depends(get_account_id)) -> int:
    """The signed-in account, if its package has the calculator."""
    if not _can_edit(account_id):
        raise HTTPException(403, "Your package does not include this feature", headers=NO_STORE)
    return account_id


_ONCE = {"amount": None, "currency": "EUR", "frequency": "once", "months": None, "refundable": None}
#: For estimates that were saved before these costs existed.
_ADDED_COSTS = {"arrival_travel": {"state": "unknown", **_ONCE}, "arrival_stay": {"state": "not_paid", **_ONCE}}

_ADDED = {"currency": "EUR", "years": 3, "scholarship": {"amount": None, "currency": "EUR", "frequency": "month"}}


def _content(estimate: CostEstimateDB) -> dict:
    """As the page expects it now. Rates were typed by the student before the site got them."""
    content = {**_ADDED, **estimate.content, "costs": {**_ADDED_COSTS, **estimate.content["costs"]}}
    content.pop("rates", None)
    return content


def _answer(estimate: CostEstimateDB) -> dict:
    return {
        "id": estimate.id, "content": _content(estimate), "revision": estimate.revision, "saved_at": estimate.saved_at,
    }


def _wait_for_others(db: Database, account_id: int) -> None:
    """Until the commit, the account's other requests wait here, so that two at once cannot pass a limit.
    SQLite, which has no lock of rows, lets every write wait for the one before."""
    db.execute(select(StudentProfileDB.id).where(StudentProfileDB.id == account_id).with_for_update(key_share=True))


def _of(db: Database, account_id: int):
    return db.query(CostEstimateDB).filter(CostEstimateDB.student_profile_id == account_id)


def _own(db: Database, account_id: int, estimate_id: int) -> CostEstimateDB:
    estimate = _of(db, account_id).filter(CostEstimateDB.id == estimate_id).first()
    if estimate is None:
        raise HTTPException(404, "Not found", headers=NO_STORE)
    return estimate


def _stored(content: EstimateContent) -> dict:
    return content.model_dump(by_alias=True)


def _limits(account_id: int) -> dict[str, Optional[int]]:
    return COST_LIMITS[package_of(account_id)]


def _exports_used(db: Database, account_id: int) -> int:
    return db.query(CostExportDB).filter(CostExportDB.student_profile_id == account_id).count()


@router.get("/api/costs")
def get_costs(db: Database, account_id: int = Depends(get_account_id)):
    can_edit = _can_edit(account_id)
    return {
        "can_edit": can_edit,
        "limits": _limits(account_id),
        "exports_used": _exports_used(db, account_id),
        "estimates": [_answer(estimate) for estimate in _of(db, account_id).order_by(CostEstimateDB.id)],
        "test_data": sample_costs() if can_edit else {"universities": [], "records": []},
    }


@router.get("/api/costs/rates")
def get_rates(db: Database, account_id: int = Depends(get_account_id)):
    return {"rates": latest_rates(db)}


@router.post(ESTIMATES, status_code=201)
def create_estimate(request: NewEstimate, db: Database, account_id: int = Depends(get_editor_id)):
    limit = _limits(account_id)["estimates"]
    new = new_version(_stored(request.content))
    values = {"student_profile_id": account_id, **new}
    row = select(*(literal(value, getattr(CostEstimateDB, name).type) for name, value in values.items()))
    if limit is not None:
        # Counted in the statement that adds it, for SQLite
        _wait_for_others(db, account_id)
        mine = CostEstimateDB.student_profile_id == account_id
        row = row.where(select(func.count()).select_from(CostEstimateDB).where(mine).scalar_subquery() < limit)
    estimate_id = db.execute(
        insert(CostEstimateDB).from_select(list(values), row).returning(CostEstimateDB.id)
    ).scalar()
    db.commit()
    if estimate_id is None:
        raise HTTPException(409, "There is no room for another estimate", headers=NO_STORE)
    return {"id": estimate_id, **new}


@router.put(f"{ESTIMATES}/{{estimate_id}}")
def change_estimate(
    estimate_id: EstimateId, request: ChangedEstimate, db: Database, account_id: int = Depends(get_editor_id),
):
    """Saves only over the revision that the page knows, so that a second tab never overwrites silently."""
    estimate = _own(db, account_id, estimate_id)
    content = _stored(request.content)
    if _content(estimate) == content:
        return _answer(estimate)  # also when the answer to an earlier try got lost
    new = new_version(content)
    changed = update(CostEstimateDB).where(
        CostEstimateDB.id == estimate_id, CostEstimateDB.student_profile_id == account_id,
        CostEstimateDB.revision == request.revision,
    ).values(**new)
    is_saved = db.execute(changed, execution_options={"synchronize_session": False}).rowcount == 1
    db.commit()
    if not is_saved:
        raise HTTPException(409, "This estimate was changed elsewhere", headers=NO_STORE)
    return {"id": estimate_id, **new}


@router.delete(f"{ESTIMATES}/{{estimate_id}}")
def delete_estimate(estimate_id: EstimateId, db: Database, account_id: int = Depends(get_account_id)):
    db.delete(_own(db, account_id, estimate_id))
    db.commit()
    return {"deleted": True}


@router.delete(ESTIMATES)
def delete_estimates(db: Database, account_id: int = Depends(get_account_id)):
    _of(db, account_id).delete()
    db.commit()
    return {"deleted": True}


@router.post("/api/costs/exports")
def count_export(request: NewExport, db: Database, account_id: int = Depends(get_editor_id)):
    """Allows one more file, which the page has already made. A key that was counted before is allowed again."""
    limit = _limits(account_id)["exports"]
    mine = CostExportDB.student_profile_id == account_id
    row = select(*map(literal, (account_id, request.format, request.key, f"{datetime.utcnow().isoformat()}Z")))
    if limit is not None:
        # Counted in the statement that adds it, for SQLite
        _wait_for_others(db, account_id)
        row = row.where(select(func.count()).select_from(CostExportDB).where(mine).scalar_subquery() < limit)
    try:
        is_counted = db.execute(
            insert(CostExportDB).from_select(["student_profile_id", "format", "key", "created_at"], row)
        ).rowcount == 1
        db.commit()
    except IntegrityError:
        db.rollback()
        is_counted = True  # by an earlier request with this key
    if not is_counted and not db.query(CostExportDB.id).filter(mine, CostExportDB.key == request.key).first():
        raise HTTPException(409, "There is no export left", headers=NO_STORE)
    return {"used": _exports_used(db, account_id), "limit": limit}

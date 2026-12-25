"""A student's applications and their own dates. Contracts: docs/decisions/0021-applications-and-deadlines.md and 0022"""
from datetime import datetime
from typing import Annotated, Iterator

from fastapi import APIRouter, Depends, HTTPException, Path, Response
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.application_schemas import MAX_ID, ChangedDate, NewApplication, NewDate, Settings, TypedApplication
from app.api.dependencies import NO_STORE, get_account_id, package_of
from app.core.packages import PackageFeature, has_feature_access
from app.db.database import ApplicationDateDB, ApplicationDB, ProgramDB, SessionLocal, StudentProfileDB, UniversityDB

MAX_APPLICATIONS = 50
MAX_DATES = 500
DEFAULT_REMINDER_DAYS = 7

APPLICATIONS = "/api/applications"
DATES = "/api/application-dates"
SETTINGS = "/api/application-settings"
EntryId = Annotated[int, Path(ge=1, le=MAX_ID)]


def _error(status: int, detail: str) -> HTTPException:
    return HTTPException(status, detail, headers=NO_STORE)


def _session(response: Response) -> Iterator[Session]:
    response.headers.update(NO_STORE)
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


# "function": the connection is free again before the answer is sent.
Database = Annotated[Session, Depends(_session, scope="function")]


def _can_edit(account_id: int) -> bool:
    return has_feature_access(package_of(account_id), PackageFeature.DEADLINE_TIMELINE)


def get_editor_id(account_id: int = Depends(get_account_id)) -> int:
    """The signed-in account, if its package lets it add and change entries."""
    if not _can_edit(account_id):
        raise _error(403, "Your package does not include this feature")
    return account_id


router = APIRouter()


def _now() -> str:
    return f"{datetime.utcnow().isoformat()}Z"


def _own(db: Session, table, entry_id: int, account_id: int):
    """The account's entry. Another account's is reported like a missing one."""
    entry = db.query(table).filter(table.id == entry_id, table.student_profile_id == account_id).first()
    if entry is None:
        raise _error(404, "Not found")
    return entry


def _check_room(db: Session, table, account_id: int, limit: int) -> None:
    if db.query(table).filter(table.student_profile_id == account_id).count() >= limit:
        raise _error(409, f"You can have at most {limit}")


def _application(entry: ApplicationDB) -> dict:
    return {key: getattr(entry, key) for key in ("id", "program_id", "program_name", "university_name", "created_at")}


def _date(entry: ApplicationDateDB) -> dict:
    keys = ("id", "application_id", "title", "date", "time", "time_zone", "note", "done", "created_at")
    # Official dates will name their source here.
    return {**{key: getattr(entry, key) for key in keys}, "source": "student", "source_url": None, "academic_year": None}


@router.get(APPLICATIONS)
def list_applications(db: Database, account_id: int = Depends(get_account_id)):
    applications = db.query(ApplicationDB).filter(ApplicationDB.student_profile_id == account_id).order_by(ApplicationDB.id)
    dates = db.query(ApplicationDateDB).filter(ApplicationDateDB.student_profile_id == account_id)
    reminder_days = db.query(StudentProfileDB.reminder_days).filter(StudentProfileDB.id == account_id).scalar()
    return {
        "can_edit": _can_edit(account_id),
        "applications": [_application(entry) for entry in applications],
        "dates": [_date(entry) for entry in sorted(dates, key=lambda each: (each.date, each.time or "", each.id))],
        "reminder_days": reminder_days or DEFAULT_REMINDER_DAYS,
    }


@router.put(SETTINGS)
def change_settings(request: Settings, db: Database, account_id: int = Depends(get_editor_id)):
    db.query(StudentProfileDB).filter(StudentProfileDB.id == account_id).update({"reminder_days": request.reminder_days})
    db.commit()
    return {"reminder_days": request.reminder_days}


@router.post(APPLICATIONS, status_code=201)
def add_application(
    request: NewApplication, db: Database, account_id: int = Depends(get_editor_id)
):
    names = (request.program_name, request.university_name)
    if request.program_id is not None:
        names = (
            db.query(ProgramDB.name, UniversityDB.name)
            .join(UniversityDB, UniversityDB.id == ProgramDB.university_id)
            .filter(ProgramDB.id == request.program_id).first()
        )
        if names is None:
            raise _error(404, "Not found")
    _check_room(db, ApplicationDB, account_id, MAX_APPLICATIONS)
    entry = ApplicationDB(
        student_profile_id=account_id, program_id=request.program_id, program_name=names[0], university_name=names[1],
        created_at=_now(),
    )
    db.add(entry)
    try:
        db.commit()
    except IntegrityError:  # the table allows a program once per account
        db.rollback()
        raise _error(409, "This program is already in your applications") from None
    return _application(entry)


@router.put(f"{APPLICATIONS}/{{entry_id}}")
def change_application(
    entry_id: EntryId, request: TypedApplication, db: Database, account_id: int = Depends(get_editor_id)
):
    entry = _own(db, ApplicationDB, entry_id, account_id)
    if entry.program_id is not None:
        raise _error(409, "The names of a program from the catalog cannot be changed")
    entry.program_name, entry.university_name = request.program_name, request.university_name
    db.commit()
    return _application(entry)


@router.delete(f"{APPLICATIONS}/{{entry_id}}")
def delete_application(entry_id: EntryId, db: Database, account_id: int = Depends(get_account_id)):
    entry = _own(db, ApplicationDB, entry_id, account_id)
    db.query(ApplicationDateDB).filter(ApplicationDateDB.application_id == entry.id).delete()
    db.delete(entry)
    db.commit()
    return {"deleted": True}


@router.post(DATES, status_code=201)
def add_date(request: NewDate, db: Database, account_id: int = Depends(get_editor_id)):
    if request.application_id is not None:
        _own(db, ApplicationDB, request.application_id, account_id)
    _check_room(db, ApplicationDateDB, account_id, MAX_DATES)
    entry = ApplicationDateDB(student_profile_id=account_id, done=False, created_at=_now(), **request.model_dump())
    db.add(entry)
    db.commit()
    return _date(entry)


@router.put(f"{DATES}/{{entry_id}}")
def change_date(
    entry_id: EntryId, request: ChangedDate, db: Database, account_id: int = Depends(get_editor_id)
):
    entry = _own(db, ApplicationDateDB, entry_id, account_id)
    if request.application_id is not None:
        _own(db, ApplicationDB, request.application_id, account_id)
    for name, value in request.model_dump().items():
        setattr(entry, name, value)
    db.commit()
    return _date(entry)


@router.delete(f"{DATES}/{{entry_id}}")
def delete_date(entry_id: EntryId, db: Database, account_id: int = Depends(get_account_id)):
    db.delete(_own(db, ApplicationDateDB, entry_id, account_id))
    db.commit()
    return {"deleted": True}

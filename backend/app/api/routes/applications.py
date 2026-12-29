"""A student's applications with their dates and documents. Contracts: docs/decisions/0021-applications-and-deadlines.md, 0022 and 0024"""
from datetime import datetime
from typing import Annotated, Iterator

from fastapi import APIRouter, Depends, HTTPException, Path, Response
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.application_schemas import (
    MAX_ID, ChangedDate, ChangedDocument, NewApplication, NewDate, NewDocuments, Settings, TypedApplication,
)
from app.api.dependencies import NO_STORE, get_account_id, package_of
from app.core.packages import PackageFeature, has_feature_access
from app.db.database import (
    ApplicationDateDB, ApplicationDB, ApplicationDocumentDB, LetterHistoryDB, LetterPartDB, ProgramDB, RecommendationPartDB,
    SessionLocal, StudentProfileDB, UniversityDB,
)

MAX_APPLICATIONS = 50
MAX_DATES = 500
MAX_DOCUMENTS = 30  # per application
DEFAULT_REMINDER_DAYS = 7

APPLICATIONS = "/api/applications"
DATES = "/api/application-dates"
DOCUMENTS = "/api/application-documents"
SETTINGS = "/api/application-settings"
# Official dates and requirements will name their source here.
ADDED_BY_STUDENT = {"source": "student", "source_url": None, "academic_year": None}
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


def own_entry(db: Session, table, entry_id: int, account_id: int):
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
    return {**{key: getattr(entry, key) for key in keys}, **ADDED_BY_STUDENT}


def _document(entry: ApplicationDocumentDB) -> dict:
    keys = ("id", "application_id", "kind", "name", "status", "due_date", "note", "created_at")
    return {**{key: getattr(entry, key) for key in keys}, **ADDED_BY_STUDENT}


def _commit_documents(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:  # the table allows a general document once per application
        db.rollback()
        raise _error(409, "This document is already in the checklist") from None


@router.get(APPLICATIONS)
def list_applications(db: Database, account_id: int = Depends(get_account_id)):
    applications = db.query(ApplicationDB).filter(ApplicationDB.student_profile_id == account_id).order_by(ApplicationDB.id)
    dates = db.query(ApplicationDateDB).filter(ApplicationDateDB.student_profile_id == account_id)
    documents = db.query(ApplicationDocumentDB).filter(ApplicationDocumentDB.student_profile_id == account_id)

    def with_part(table) -> list[int]:
        found = db.query(table.application_id).filter(table.student_profile_id == account_id).distinct()
        return [application_id for (application_id,) in found.order_by(table.application_id)]

    reminder_days = db.query(StudentProfileDB.reminder_days).filter(StudentProfileDB.id == account_id).scalar()
    return {
        "can_edit": _can_edit(account_id),
        "applications": [_application(entry) for entry in applications],
        "dates": [_date(entry) for entry in sorted(dates, key=lambda each: (each.date, each.time or "", each.id))],
        "documents": [_document(entry) for entry in documents.order_by(ApplicationDocumentDB.id)],
        "letters": with_part(LetterPartDB),
        "recommendations": with_part(RecommendationPartDB),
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
    entry = own_entry(db, ApplicationDB, entry_id, account_id)
    if entry.program_id is not None:
        raise _error(409, "The names of a program from the catalog cannot be changed")
    entry.program_name, entry.university_name = request.program_name, request.university_name
    db.commit()
    return _application(entry)


@router.delete(f"{APPLICATIONS}/{{entry_id}}")
def delete_application(entry_id: EntryId, db: Database, account_id: int = Depends(get_account_id)):
    entry = own_entry(db, ApplicationDB, entry_id, account_id)
    for table in (ApplicationDateDB, ApplicationDocumentDB, LetterPartDB, LetterHistoryDB, RecommendationPartDB):
        db.query(table).filter(table.application_id == entry.id).delete()
    db.delete(entry)
    db.commit()
    return {"deleted": True}


@router.post(DATES, status_code=201)
def add_date(request: NewDate, db: Database, account_id: int = Depends(get_editor_id)):
    if request.application_id is not None:
        own_entry(db, ApplicationDB, request.application_id, account_id)
    _check_room(db, ApplicationDateDB, account_id, MAX_DATES)
    entry = ApplicationDateDB(student_profile_id=account_id, done=False, created_at=_now(), **request.model_dump())
    db.add(entry)
    db.commit()
    return _date(entry)


@router.put(f"{DATES}/{{entry_id}}")
def change_date(
    entry_id: EntryId, request: ChangedDate, db: Database, account_id: int = Depends(get_editor_id)
):
    entry = own_entry(db, ApplicationDateDB, entry_id, account_id)
    if request.application_id is not None:
        own_entry(db, ApplicationDB, request.application_id, account_id)
    for name, value in request.model_dump().items():
        setattr(entry, name, value)
    db.commit()
    return _date(entry)


@router.delete(f"{DATES}/{{entry_id}}")
def delete_date(entry_id: EntryId, db: Database, account_id: int = Depends(get_account_id)):
    db.delete(own_entry(db, ApplicationDateDB, entry_id, account_id))
    db.commit()
    return {"deleted": True}


@router.post(DOCUMENTS, status_code=201)
def add_documents(request: NewDocuments, db: Database, account_id: int = Depends(get_editor_id)):
    """Adds all of them or none."""
    application = own_entry(db, ApplicationDB, request.application_id, account_id)
    there = db.query(ApplicationDocumentDB).filter(ApplicationDocumentDB.application_id == application.id).count()
    if there + len(request.documents) > MAX_DOCUMENTS:
        raise _error(409, f"You can have at most {MAX_DOCUMENTS}")
    now = _now()
    added = []
    for document in request.documents:
        entry = ApplicationDocumentDB(
            student_profile_id=account_id, application_id=application.id, status="todo", due_date=request.due_date,
            created_at=now, **document.model_dump(),
        )
        db.add(entry)
        added.append(entry)
    _commit_documents(db)
    return {"documents": [_document(entry) for entry in added]}


@router.put(f"{DOCUMENTS}/{{entry_id}}")
def change_document(
    entry_id: EntryId, request: ChangedDocument, db: Database, account_id: int = Depends(get_editor_id)
):
    entry = own_entry(db, ApplicationDocumentDB, entry_id, account_id)
    for name, value in request.model_dump().items():
        setattr(entry, name, value)
    _commit_documents(db)
    return _document(entry)


@router.delete(f"{DOCUMENTS}/{{entry_id}}")
def delete_document(entry_id: EntryId, db: Database, account_id: int = Depends(get_account_id)):
    db.delete(own_entry(db, ApplicationDocumentDB, entry_id, account_id))
    db.commit()
    return {"deleted": True}

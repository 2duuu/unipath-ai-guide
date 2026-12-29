"""CV and letter training: what the student wrote. Contracts: docs/decisions/0028-cv-and-letter-training.md and 0031"""
from datetime import datetime
from typing import Annotated, Any, Iterator, Optional
from uuid import uuid4

from fastapi import APIRouter, Body, Depends, HTTPException, Response
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from sqlalchemy import update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.api.dependencies import NO_STORE, get_account_id, package_of
from app.api.training_schemas import CV_PARTS, InterviewRequest, RephraseRequest
from app.core.packages import PackageFeature, has_feature_access
from app.db.database import CVPartDB, SessionLocal
from app.llm.config import LLMSettings, get_llm_settings
from app.llm.interview import interview
from app.llm.provider import LLMProvider
from app.llm.rephrase import rephrase
from app.llm.service import get_llm_provider

router = APIRouter()
CV = "/api/training/cv"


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
    return has_feature_access(package_of(account_id), PackageFeature.CV_TRAINING)


def get_writer_id(account_id: int = Depends(get_account_id)) -> int:
    """The signed-in account, if its package lets it write."""
    if not _can_edit(account_id):
        raise HTTPException(403, "Your package does not include this feature", headers=NO_STORE)
    return account_id


def _answer(part: CVPartDB) -> dict:
    return {"content": part.content, "revision": part.revision, "saved_at": part.saved_at}


@router.get("/api/training")
def get_training(
    db: Database, account_id: int = Depends(get_account_id), settings: LLMSettings = Depends(get_llm_settings),
):
    parts = {part.part: _answer(part) for part in db.query(CVPartDB).filter(CVPartDB.student_profile_id == account_id)}
    can_edit = _can_edit(account_id)
    return {
        "can_edit": can_edit,
        "rephrase": {"service": settings.service_name} if can_edit and settings.rephrase_usable else None,
        "cv": {name: parts[name] for name in CV_PARTS if name in parts},
    }


def _checked(part: str, body) -> dict:
    """The body in the form of its part. Each part has its own, which one route cannot declare."""
    if part not in CV_PARTS:
        raise HTTPException(404, "Not found", headers=NO_STORE)
    try:
        return CV_PARTS[part].model_validate(body).model_dump()
    except ValidationError as error:
        raise RequestValidationError([{**item, "loc": ("body", *item["loc"])} for item in error.errors()]) from None


def _save(part: str, content, known_revision: str | None, db: Session, account_id: int) -> dict:
    """Saves only over the revision that the page knows, so that a second tab never overwrites silently."""
    own = (CVPartDB.student_profile_id == account_id, CVPartDB.part == part)
    saved = db.query(CVPartDB).filter(*own).first()
    if saved is not None and saved.content == content:
        return _answer(saved)  # also when the answer to an earlier try got lost
    new = {"content": content, "revision": uuid4().hex, "saved_at": f"{datetime.utcnow().isoformat()}Z"}
    try:
        if known_revision is None:
            db.add(CVPartDB(student_profile_id=account_id, part=part, **new))  # refused if there is one
            is_saved = True
        else:
            is_saved = db.execute(update(CVPartDB).where(*own, CVPartDB.revision == known_revision).values(**new)).rowcount == 1
        db.commit()
    except IntegrityError:
        db.rollback()
        is_saved = False
    if not is_saved:
        raise HTTPException(409, "This part was changed elsewhere", headers=NO_STORE)
    return new


@router.put(f"{CV}/{{part}}")
def save_cv_part(part: str, db: Database, body: Any = Body(), account_id: int = Depends(get_writer_id)):
    request = _checked(part, body)
    return _save(part, request["content"], request["revision"], db, account_id)


@router.delete(CV)
def delete_cv(db: Database, account_id: int = Depends(get_account_id)):
    db.query(CVPartDB).filter(CVPartDB.student_profile_id == account_id).delete()
    db.commit()
    return {"deleted": True}


# Not async: the provider call blocks, so FastAPI runs this in its thread pool.
@router.post("/api/training/rephrase")
def rephrase_entry(
    request: RephraseRequest,
    db: Database,
    account_id: int = Depends(get_writer_id),
    settings: LLMSettings = Depends(get_llm_settings),
    provider: Optional[LLMProvider] = Depends(get_llm_provider),
):
    """Nothing of it is stored or logged."""
    return rephrase(db, account_id, package_of(account_id).value, _name(db, account_id), request, settings, provider)


@router.post("/api/training/interview")
def interview_about_entry(
    request: InterviewRequest,
    db: Database,
    account_id: int = Depends(get_writer_id),
    settings: LLMSettings = Depends(get_llm_settings),
    provider: Optional[LLMProvider] = Depends(get_llm_provider),
):
    """Nothing of it is stored or logged."""
    return interview(db, account_id, package_of(account_id).value, _name(db, account_id), request, settings, provider)


def _name(db: Session, account_id: int) -> str:
    """The student's name in the CV, to leave it out of what is sent."""
    contact = db.query(CVPartDB.content).filter(
        CVPartDB.student_profile_id == account_id, CVPartDB.part == "contact",
    ).scalar()
    return (contact or {}).get("name", "")

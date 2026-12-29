"""The motivation letter of each application, and how it was written. Contract: docs/decisions/0033-motivation-letter.md"""
import logging
from datetime import datetime, timedelta
from typing import Any, Optional

from fastapi import APIRouter, Body, Depends, HTTPException
from fastapi.exceptions import RequestValidationError
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session

from app.api.dependencies import NO_STORE, get_account_id, package_of
from app.api.routes.applications import EntryId, own_entry
from app.api.routes.training import Database, checked_part, name_in_cv, new_version, part_answer, save_part
from app.api.training_schemas import LETTER_PARTS, LETTER_TOPICS, LetterCopy, LetterInterviewRequest
from app.core.packages import PackageFeature, has_feature_access
from app.db.database import ApplicationDB, LetterHistoryDB, LetterPartDB
from app.llm.config import LLMSettings, get_llm_settings
from app.llm.letter_interview import interview_for_letter
from app.llm.provider import LLMProvider
from app.llm.service import get_llm_provider

logger = logging.getLogger(__name__)

router = APIRouter()
LETTER = "/api/training/letters/{application_id}"
SAME_SITTING = timedelta(minutes=10)
MAX_HISTORY = 300
COPIED = ("opening", "field", "experiences", "next")  # never "program", which is about one university
COPIED_DETAILS = ("language", "name", "email", "phone", "closing")
NEW_DETAILS = {
    "language": "en", "greeting": "", "closing": "", "name": "", "email": "", "phone": "", "program": "", "university": "",
    "min": None, "max": None, "unit": "words",
}


def _error(status: int, detail: str) -> HTTPException:
    return HTTPException(status, detail, headers=NO_STORE)


def get_writer_id(account_id: int = Depends(get_account_id)) -> int:
    """The signed-in account, if its package lets it write letters."""
    if not has_feature_access(package_of(account_id), PackageFeature.MOTIVATION_LETTER_TRAINING):
        raise _error(403, "Your package does not include this feature")
    return account_id


def _now() -> datetime:
    return datetime.utcnow()


def _parts(db: Session, application_id: int) -> dict[str, LetterPartDB]:
    return {each.part: each for each in db.query(LetterPartDB).filter_by(application_id=application_id)}


def _has_words(content: dict) -> bool:
    return bool(content["text"].strip()) or any(each["answer"].strip() for each in content["answers"])


# --- History ---

def _add_history(db: Session, own: dict, kind: str, content: dict, copied_from: str | None = None) -> None:
    now = f"{_now().isoformat()}Z"
    db.add(LetterHistoryDB(
        **own, kind=kind, text=content["text"], answers=content["answers"], draft=content["draft"], copied_from=copied_from,
        started_at=now, updated_at=now,
    ))
    db.flush()
    rows = db.query(LetterHistoryDB.id).filter_by(application_id=own["application_id"])
    oldest_kept = rows.order_by(LetterHistoryDB.id.desc()).offset(MAX_HISTORY - 1).limit(1).scalar()
    if oldest_kept is not None:
        db.query(LetterHistoryDB).filter(
            LetterHistoryDB.application_id == own["application_id"], LetterHistoryDB.id < oldest_kept).delete()


def _record_version(db: Session, own: dict, content: dict) -> None:
    """What was saved, together with what the student wrote just before."""
    last = db.query(LetterHistoryDB).filter_by(**own).order_by(LetterHistoryDB.id.desc()).first()
    if last is None and not content["text"].strip() and not content["answers"]:
        return
    now = _now()
    is_same_sitting = (
        last is not None and last.kind == "version"
        and now - datetime.fromisoformat(last.started_at.removesuffix("Z")) < SAME_SITTING
        and not (last.text.strip() and not content["text"].strip())
        and not (last.answers and not content["answers"])
        and content["draft"] in (None, last.draft)
    )
    if not is_same_sitting:
        return _add_history(db, own, "version", content)
    last.text, last.answers, last.draft = content["text"], content["answers"], content["draft"]
    last.updated_at = f"{now.isoformat()}Z"


@router.get(f"{LETTER}/history")
def get_history(application_id: EntryId, db: Database, account_id: int = Depends(get_account_id)):
    own_entry(db, ApplicationDB, application_id, account_id)
    keys = ("id", "section", "kind", "text", "answers", "draft", "copied_from", "started_at", "updated_at")
    rows = db.query(LetterHistoryDB).filter_by(application_id=application_id).order_by(LetterHistoryDB.id)
    return {"history": [{key: getattr(row, key) for key in keys} for row in rows]}


@router.delete(f"{LETTER}/history")
def delete_history(application_id: EntryId, db: Database, account_id: int = Depends(get_account_id)):
    own_entry(db, ApplicationDB, application_id, account_id)
    db.query(LetterHistoryDB).filter_by(application_id=application_id).delete()
    db.commit()
    return {"deleted": True}


# --- The letter ---

@router.put(f"{LETTER}/{{part}}")
def save_letter_part(
    application_id: EntryId, part: str, db: Database, body: Any = Body(), account_id: int = Depends(get_writer_id),
):
    own_entry(db, ApplicationDB, application_id, account_id)
    request = checked_part(LETTER_PARTS, part, body)
    content = request["content"]
    letter = {"student_profile_id": account_id, "application_id": application_id}

    def record():
        if part in LETTER_TOPICS:
            _record_version(db, {**letter, "section": part}, content)

    return save_part(db, LetterPartDB, {**letter, "part": part}, content, request["revision"], record)


@router.delete(LETTER)
def delete_letter(application_id: EntryId, db: Database, account_id: int = Depends(get_account_id)):
    own_entry(db, ApplicationDB, application_id, account_id)
    for table in (LetterPartDB, LetterHistoryDB):
        db.query(table).filter_by(application_id=application_id).delete()
    db.commit()
    return {"deleted": True}


@router.post(f"{LETTER}/copy", status_code=201)
def copy_letter(application_id: EntryId, request: LetterCopy, db: Database, account_id: int = Depends(get_writer_id)):
    """Starts a letter from another one of the student."""
    if request.from_ == application_id:
        raise RequestValidationError([{"type": "value_error", "loc": ("body", "from"), "msg": "Must be another letter"}])
    own_entry(db, ApplicationDB, application_id, account_id)
    source = own_entry(db, ApplicationDB, request.from_, account_id)
    own, other = _parts(db, application_id), _parts(db, source.id)
    copied = {part: other[part].content for part in COPIED if part in other and _has_words(other[part].content)}
    if not copied or any(_has_words(own[part].content) for part in LETTER_TOPICS if part in own):
        raise _error(409, "There is nothing to copy, or this letter was started already")
    if "details" in other and "details" not in own:
        details = {key: other["details"].content[key] for key in COPIED_DETAILS}
        copied["details"] = {**NEW_DETAILS, **details}
    letter = {"student_profile_id": account_id, "application_id": application_id}
    try:
        for part, content in copied.items():
            if part in own:
                db.delete(own[part])
                db.flush()
            db.add(LetterPartDB(**letter, part=part, **new_version(content)))
            if part in LETTER_TOPICS:
                name = f"{source.program_name}, {source.university_name}"
                _add_history(db, {**letter, "section": part}, "copied", content, name)
        db.commit()
    except IntegrityError:  # another tab was faster
        db.rollback()
        raise _error(409, "This letter was started already") from None
    return {"letter": {part: part_answer(each) for part, each in _parts(db, application_id).items()}}


# Not async: the provider call blocks, so FastAPI runs this in its thread pool.
@router.post(f"{LETTER}/interview")
def interview_about_section(
    application_id: EntryId,
    request: LetterInterviewRequest,
    db: Database,
    account_id: int = Depends(get_writer_id),
    settings: LLMSettings = Depends(get_llm_settings),
    provider: Optional[LLMProvider] = Depends(get_llm_provider),
):
    """Keeps only the paragraph that the AI wrote, in the history. Nothing is logged."""
    application = own_entry(db, ApplicationDB, application_id, account_id)
    parts = _parts(db, application_id)
    was_started, details = bool(parts), parts.get("details")
    names = [name_in_cv(db, account_id), details.content["name"] if details else ""]
    answer = interview_for_letter(
        db, account_id, package_of(account_id).value, names, application.program_name, application.university_name, request,
        settings, provider,
    )
    if answer["paragraph"] is not None:
        content = {"text": answer["paragraph"], "answers": [each.model_dump() for each in request.answers], "draft": None}
        own = {"student_profile_id": account_id, "application_id": application_id, "section": request.section}
        try:
            _add_history(db, own, "ai_draft", content)
            # Asked after the insert, when no other request can delete them any more: writing takes a while.
            is_there = db.query(ApplicationDB.id).filter_by(id=application_id, student_profile_id=account_id).first()
            if is_there and (not was_started or db.query(LetterPartDB.id).filter_by(application_id=application_id).first()):
                db.commit()
            else:
                db.rollback()
        except SQLAlchemyError as error:
            db.rollback()  # the student should not lose the paragraph because of its history
            logger.error("The history of a letter could not be stored: %s", type(error).__name__)
    return answer

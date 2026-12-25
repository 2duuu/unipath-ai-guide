"""What a student may send for applications, dates and documents. Contracts: docs/decisions/0021-applications-and-deadlines.md, 0022 and 0024"""
import re
import unicodedata
from datetime import date
from functools import lru_cache
from typing import Annotated, List, Literal, Optional
from zoneinfo import available_timezones

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StrictBool, StrictInt, StrictStr, model_validator

MAX_ID = 2**63 - 1  # what the database can hold


def _clean(text: str, allowed: str = "") -> str:
    text = text.strip(" \r\n")
    # Cc: control characters; Cs: halves of characters, which cannot be stored.
    if any(unicodedata.category(character) in ("Cc", "Cs") and character not in allowed for character in text):
        raise ValueError("Control characters are not allowed")
    return text


def _line(text: str) -> str:
    text = _clean(text)
    if not 1 <= len(text) <= 200:
        raise ValueError("Must have 1 to 200 characters")
    return text


def _note(text: str) -> Optional[str]:
    text = _clean(text.replace("\r\n", "\n"), allowed="\n")
    if len(text) > 1000:
        raise ValueError("Must have at most 1000 characters")
    return text or None


def _day(text: str) -> str:
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", text) or not 2000 <= date.fromisoformat(text).year <= 2100:
        raise ValueError("Must be a day from 2000 to 2100")
    return text


@lru_cache(maxsize=1)
def _zones() -> set:
    return available_timezones()


def _zone(name: str) -> str:
    if name not in _zones():
        raise ValueError("Must be an IANA time zone")
    return name


def _reminder_days(days: int) -> int:
    if days not in (7, 3, 1):
        raise ValueError("Must be 7, 3 or 1")
    return days


Id = Annotated[StrictInt, Field(ge=1, le=MAX_ID)]
Line = Annotated[StrictStr, AfterValidator(_line)]
Day = Annotated[StrictStr, AfterValidator(_day)]
Note = Annotated[StrictStr, AfterValidator(_note)]


class _Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class TypedApplication(_Request):
    program_name: Line
    university_name: Line


class NewApplication(_Request):
    """A program from the catalog, or the names of any other."""
    program_id: Optional[Id] = None
    program_name: Optional[Line] = None
    university_name: Optional[Line] = None

    @model_validator(mode="after")
    def _one_kind(self):
        given = [name for name in ("program_id", "program_name", "university_name") if getattr(self, name) is not None]
        if given not in (["program_id"], ["program_name", "university_name"]):
            raise ValueError("Send program_id, or both names")
        return self


class NewDate(_Request):
    application_id: Optional[Id] = None
    title: Line
    date: Day
    time: Optional[Annotated[StrictStr, Field(pattern=r"^([01][0-9]|2[0-3]):[0-5][0-9]$")]] = None
    time_zone: Optional[Annotated[StrictStr, AfterValidator(_zone)]] = None
    note: Optional[Note] = None

    @model_validator(mode="after")
    def _time_with_zone(self):
        if (self.time is None) != (self.time_zone is None):
            raise ValueError("A time and its time zone come together")
        return self


class ChangedDate(NewDate):
    """Replaces the whole date. `done` is required, so that a change never reopens a date by accident."""
    done: StrictBool


class ChecklistDocument(_Request):
    """A document of the general list, or the name of any other."""
    kind: Optional[Literal[
        "diploma", "identity", "language_certificate", "cv", "motivation_letter", "recommendation_letter"
    ]] = None
    name: Optional[Line] = None

    @model_validator(mode="after")
    def _one_of_them(self):
        if (self.kind is None) == (self.name is None):
            raise ValueError("Send kind or name")
        return self


class NewDocuments(_Request):
    application_id: Id
    documents: Annotated[List[ChecklistDocument], Field(min_length=1, max_length=20)]
    due_date: Optional[Day] = None


class ChangedDocument(ChecklistDocument):
    """Replaces the whole document. `status` is required, so that a change never resets it by accident."""
    status: Literal["todo", "in_progress", "ready", "sent"]
    due_date: Optional[Day] = None
    note: Optional[Note] = None


class Settings(_Request):
    reminder_days: Annotated[StrictInt, AfterValidator(_reminder_days)]

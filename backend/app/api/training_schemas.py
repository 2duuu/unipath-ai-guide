"""What a student may save of a CV. Contract: "Data" in docs/decisions/0028-cv-and-letter-training.md"""
import unicodedata
from typing import Annotated, List, Literal, Optional

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StrictStr


def _text(limit: int, allowed: str = ""):
    """A text exactly as typed; empty is allowed, because unfinished work is saved too."""
    def check(text: str) -> str:
        text = text.replace("\r\n", "\n")
        # Cc: control characters; Cs: halves of characters, which cannot be stored.
        if any(unicodedata.category(character) in ("Cc", "Cs") and character not in allowed for character in text):
            raise ValueError("Control characters are not allowed")
        if len(text) > limit:
            raise ValueError(f"Must have at most {limit} characters")
        return text
    return Annotated[StrictStr, AfterValidator(check)]


Line = _text(200)
Short = _text(40)
Details = _text(1000, allowed="\n")


class _Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Contact(_Request):
    """Never a birth date, a photo, an address or an identity number."""
    name: Line
    email: Line
    phone: Short


class Experience(_Request):
    title: Line
    place: Line
    start: Short
    end: Short
    details: Details


class SpokenLanguage(_Request):
    language: Line
    level: Literal["", "native", "A1", "A2", "B1", "B2", "C1", "C2"]


class Skill(_Request):
    name: Line
    details: Details


def _entries(entry):
    return Annotated[List[entry], Field(max_length=20)]


class _Part(_Request):
    revision: Optional[StrictStr]  # the one that the page knows, or null for a part that was never saved


class ContactPart(_Part):
    content: Contact


class ExperiencePart(_Part):
    content: _entries(Experience)


class LanguagesPart(_Part):
    content: _entries(SpokenLanguage)


class SkillsPart(_Part):
    content: _entries(Skill)


CV_PARTS = {
    "contact": ContactPart,
    "education": ExperiencePart,
    "projects": ExperiencePart,
    "activities": ExperiencePart,
    "languages": LanguagesPart,
    "skills": SkillsPart,
}

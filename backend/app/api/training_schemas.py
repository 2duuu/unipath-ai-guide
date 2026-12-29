"""What a student may save of a CV. Contract: "Data" in docs/decisions/0028-cv-and-letter-training.md and 0029"""
import unicodedata
from typing import Annotated, List, Literal, Optional, get_args

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StrictBool, StrictStr, model_validator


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


class Award(_Request):
    title: Line
    place: Line
    start: Short
    details: Details


class SpokenLanguage(_Request):
    language: Line
    level: Literal["", "native", "A1", "A2", "B1", "B2", "C1", "C2"]


class Skill(_Request):
    name: Line
    details: Details


Section = Literal["education", "projects", "activities", "awards", "languages", "skills"]


def _each_once(order: list) -> list:
    if sorted(order) != sorted(get_args(Section)):
        raise ValueError("Must have each section once")
    return order


class Layout(_Request):
    order: Annotated[List[Section], AfterValidator(_each_once)]
    design: Literal["modern", "classic", "compact"]
    color: Literal["blue", "navy", "green", "burgundy", "graphite"]


def _entries(entry):
    return Annotated[List[entry], Field(max_length=20)]


class _Part(_Request):
    revision: Optional[StrictStr]  # the one that the page knows, or null for a part that was never saved


class ContactPart(_Part):
    content: Contact


class ExperiencePart(_Part):
    content: _entries(Experience)


class AwardsPart(_Part):
    content: _entries(Award)


class LanguagesPart(_Part):
    content: _entries(SpokenLanguage)


class SkillsPart(_Part):
    content: _entries(Skill)


class LayoutPart(_Part):
    content: Layout


InterviewTopic = Literal["part", "amount", "change", "learned"]


class RephraseAnswer(_Request):
    question: _text(300)
    answer: _text(500, allowed="\n")


def _not_blank(text: str) -> str:
    if not text.strip():
        raise ValueError("Must not be blank")
    return text


class RephraseRequest(_Request):
    """One entry and what the student answered. Contract: docs/decisions/0031-rephrasing-with-ai-in-the-cv.md"""
    section: Literal["education", "projects", "activities", "awards", "skills"]
    title: Line
    text: Annotated[Details, AfterValidator(_not_blank)]
    language: Literal["en", "ro"]
    answers: Annotated[List[RephraseAnswer], Field(max_length=2)]


class InterviewAnswer(RephraseAnswer):
    about: InterviewTopic


class InterviewRequest(_Request):
    """One entry and its interview so far. Contract: docs/decisions/0032-interview-for-a-cv-entry.md"""
    section: Literal["education", "projects", "activities", "awards", "skills"]
    title: Line
    text: Details
    language: Literal["en", "ro"]
    ask_in: Literal["en", "ro"]
    answers: Annotated[List[InterviewAnswer], Field(max_length=4)]
    write: StrictBool

    @model_validator(mode="after")
    def _is_about_something(self):
        if not self.title.strip() and not self.text.strip():
            raise ValueError("The title and the text must not both be blank")
        if len({each.about for each in self.answers}) != len(self.answers):
            raise ValueError("The same thing must not be answered twice")
        return self


CV_PARTS = {
    "contact": ContactPart,
    "education": ExperiencePart,
    "projects": ExperiencePart,
    "activities": ExperiencePart,
    "awards": AwardsPart,
    "languages": LanguagesPart,
    "skills": SkillsPart,
    "layout": LayoutPart,
}

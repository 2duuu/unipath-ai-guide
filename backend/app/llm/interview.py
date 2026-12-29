"""An interview about one entry of a CV. Contract: docs/decisions/0032-interview-for-a-cv-entry.md"""
import logging
from typing import List, Literal, Optional, Tuple, Union

from pydantic import BaseModel, ConfigDict, StrictStr, TypeAdapter, ValidationError
from sqlalchemy.orm import Session

from app.api.training_schemas import InterviewRequest
from app.llm.config import LLMSettings
from app.llm.personal import without_personal_data
from app.llm.prompts.interview_cv_v1 import TOPICS, build_question_request, build_versions_request
from app.llm.provider import LLMProvider, LLMRequest
from app.llm.rephrase_checks import checked_question, fold, parse_suggestions
from app.llm.service import ask
from app.llm.validate import InvalidOutput

logger = logging.getLogger(__name__)

TASK = "interview_cv"


class _Question(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    about: StrictStr
    question: StrictStr


class _Done(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    done: Literal[True]


_OUTPUT = TypeAdapter(Union[_Question, _Done])


def _answer(question=None, about=None, suggestions=(), reason: Optional[str] = None) -> dict:
    return {"question": question, "about": about, "suggestions": list(suggestions), "fallback_reason": reason}


def _same(question: str) -> str:
    return " ".join(fold(question).split())


def parse_question(raw: str, language: str, given: str, left: List[str], asked: List[str], may_end: bool) -> Optional[Tuple[str, str]]:
    """The question and what it is about, or None when nothing is left to ask. Raises InvalidOutput."""
    try:
        output = _OUTPUT.validate_json(raw)
    except ValidationError:
        raise InvalidOutput("output does not match the schema") from None
    if isinstance(output, _Done):
        if not may_end:
            raise InvalidOutput("done before anything was said")
        return None
    question = checked_question(output.question, language, given)
    if output.about not in left or _same(question) in {_same(each) for each in asked}:
        raise InvalidOutput("a question that was asked already")
    return question, output.about


def next_question(
    db: Session, user_id: int, tier: str, task: str, request: LLMRequest, settings: LLMSettings, provider: LLMProvider,
    language: str, given: str, left: List[str], asked: List[str], may_end: bool,
) -> Optional[dict]:
    """The next question and what it is about, or why there is none. None when it is time to write."""
    result, reason = ask(db, user_id, tier, task, request, settings, provider)
    if result is None:
        return {"fallback_reason": reason}
    try:
        found = parse_question(result.text, language, given, left, asked, may_end)
    except InvalidOutput as error:
        logger.warning("LLM output rejected: %s", error)
        return {"about": left[0]}  # the page has its own question about it
    return {"question": found[0], "about": found[1]} if found else None


def interview(
    db: Session, user_id: int, tier: str, name: str, entry: InterviewRequest,
    settings: LLMSettings, provider: Optional[LLMProvider],
) -> dict:
    """The next question, up to two suggestions, or the reason why there is neither. `name` is the student's, to leave it out."""
    if provider is None or not settings.rephrase_usable:
        return _answer(reason="disabled")

    def clean(text: str) -> str:
        return without_personal_data(text, name)

    title, text = clean(entry.title), clean(entry.text)
    # The questions come from the page, so they are cleaned like everything else.
    answers = [
        {"about": each.about, "question": clean(each.question), "answer": clean(each.answer)} for each in entry.answers
    ]
    given = "\n".join([title, text, *(each["answer"] for each in answers)])
    has_facts = bool(text.strip()) or any(each["answer"].strip() for each in answers)
    left = [about for about in TOPICS if about not in {each["about"] for each in answers}]

    if left and not entry.write:
        request = build_question_request(
            entry.section, title, text, entry.ask_in, answers, left, settings.max_output_tokens)
        asked = [each["question"] for each in answers]
        found = next_question(
            db, user_id, tier, TASK, request, settings, provider, entry.ask_in, given, left, asked, has_facts)
        if found:
            return {**_answer(), **found}

    if not has_facts:
        return _answer(reason="no_facts")
    request = build_versions_request(entry.section, title, text, entry.language, answers, settings.max_output_tokens)
    result, reason = ask(db, user_id, tier, TASK, request, settings, provider)
    if result is None:
        return _answer(reason=reason)
    try:
        return _answer(suggestions=parse_suggestions(result.text, entry.language, entry.text, given))
    except InvalidOutput as error:
        logger.warning("LLM output rejected: %s", error)
        return _answer(reason="invalid_output")

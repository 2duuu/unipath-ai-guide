"""Rephrasing one entry of a CV with the LLM. Contract: docs/decisions/0031-rephrasing-with-ai-in-the-cv.md"""
import logging
from typing import Optional

from sqlalchemy.orm import Session

from app.api.training_schemas import RephraseRequest
from app.llm.config import LLMSettings
from app.llm.personal import without_personal_data
from app.llm.prompts.rephrase_cv_v1 import build_request
from app.llm.provider import LLMProvider
from app.llm.rephrase_checks import has_enough_facts, parse_output
from app.llm.service import ask
from app.llm.validate import InvalidOutput

logger = logging.getLogger(__name__)

TASK = "rephrase_cv"
MAX_ANSWERS = 2


def _answer(question: Optional[str] = None, suggestions=(), reason: Optional[str] = None) -> dict:
    return {"question": question, "suggestions": list(suggestions), "fallback_reason": reason}


def may_still_ask(text: str, answers: list) -> bool:
    """Who skips a question does not get another one."""
    return len(answers) < MAX_ANSWERS and all(each["answer"].strip() for each in answers) and not has_enough_facts(text)


def rephrase(
    db: Session, user_id: int, tier: str, name: str, entry: RephraseRequest,
    settings: LLMSettings, provider: Optional[LLMProvider],
) -> dict:
    """One question, up to two suggestions, or the reason why there is neither. `name` is the student's, to leave it out."""
    if provider is None or not settings.rephrase_usable:
        return _answer(reason="disabled")

    def clean(text: str) -> str:
        return without_personal_data(text, name)

    title, text = clean(entry.title), clean(entry.text)
    # The questions come from the page, so they are cleaned like everything else.
    answers = [{"question": clean(each.question), "answer": clean(each.answer)} for each in entry.answers]
    may_ask = may_still_ask(text, answers)
    request = build_request(entry.section, title, text, entry.language, answers, may_ask, settings.max_output_tokens)
    result, reason = ask(db, user_id, tier, TASK, request, settings, provider)
    if result is None:
        return _answer(reason=reason)

    given = "\n".join([title, text, *(each["answer"] for each in answers)])
    try:
        question, suggestions = parse_output(result.text, entry.language, entry.text, given, may_ask)
    except InvalidOutput as error:
        logger.warning("LLM output rejected: %s", error)
        return _answer(reason="invalid_output")
    return _answer(question, suggestions)

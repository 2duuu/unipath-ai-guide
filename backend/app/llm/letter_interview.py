"""An interview about one section of a motivation letter, and a paragraph from its answers. Contract: docs/decisions/0033-motivation-letter.md and 0041"""
import logging
from typing import List, Optional

from sqlalchemy.orm import Session

from app.api.training_schemas import LETTER_TOPICS, LetterInterviewRequest
from app.llm.config import LLMSettings
from app.llm.interview import next_question
from app.llm.letter_checks import parse_paragraph
from app.llm.personal import without_personal_data
from app.llm.prompts.interview_letter_v1 import build_paragraph_request, build_question_request
from app.llm.provider import LLMProvider
from app.llm.service import ask
from app.llm.validate import InvalidOutput

logger = logging.getLogger(__name__)

TASK = "interview_letter"
TRIES = 2


def _answer(**found) -> dict:
    return {"question": None, "about": None, "paragraph": None, "fallback_reason": None, **found}


def interview_for_letter(
    db: Session, user_id: int, tier: str, names: List[str], program: str, university: str, talk: LetterInterviewRequest,
    settings: LLMSettings, provider: Optional[LLMProvider],
) -> dict:
    """The next question, a paragraph if `talk.write`, or the reason why there is none. `names` are the student's, to leave them out.

    All are null when nothing is left to ask.
    """
    if provider is None or not settings.rephrase_usable:
        return _answer(fallback_reason="disabled")

    def clean(text: str) -> str:
        for name in names:
            text = without_personal_data(text, name)
        return text

    program, university = clean(program), clean(university)
    answers = [
        {"about": each.about, "question": clean(each.question), "answer": clean(each.answer)} for each in talk.answers
    ]
    given = "\n".join([program, university, *(each["answer"] for each in answers)])
    has_facts = any(each["answer"].strip() for each in answers)
    left = [about for about in LETTER_TOPICS[talk.section] if about not in {each["about"] for each in answers}]

    if not talk.write:
        if not left:
            return _answer()
        request = build_question_request(
            talk.section, talk.ask_in, program, university, answers, left, settings.max_output_tokens)
        asked = [each["question"] for each in answers]
        found = next_question(
            db, user_id, tier, TASK, request, settings, provider, talk.ask_in, given, left, asked, has_facts)
        return _answer(**(found or {}))

    if not has_facts:
        return _answer(fallback_reason="no_facts")
    request = build_paragraph_request(
        talk.section, talk.language, program, university, answers, settings.max_output_tokens)
    for _ in range(TRIES):
        result, reason = ask(db, user_id, tier, TASK, request, settings, provider)
        if result is None:
            return _answer(fallback_reason=reason)
        try:
            return _answer(paragraph=parse_paragraph(result.text, talk.language, given))
        except InvalidOutput as error:
            logger.warning("LLM output rejected: %s", error)
    return _answer(fallback_reason="invalid_output")

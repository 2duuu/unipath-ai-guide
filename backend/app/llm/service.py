"""Explain a saved quiz result with the LLM, falling back to a deterministic explanation."""
import logging
from typing import Optional, Tuple

from fastapi import Depends
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.db.database import QuizResultDB
from app.llm import deterministic
from app.llm.budget import fits_budget, record_usage
from app.llm.config import LLMSettings, get_llm_settings
from app.llm.evidence import EvidencePack, build_evidence
from app.llm.prompts.explain_results_v1 import build_request
from app.llm.provider import (
    LLMProvider,
    LLMRequest,
    LLMResult,
    OpenAICompatibleProvider,
    ProviderError,
)
from app.llm.schemas import (
    ExplainResultsOutput,
    FallbackReason,
    ModelExplanation,
    Statement,
    UniversityExplanation,
)
from app.llm.switching import SwitchingProvider
from app.llm.validate import InvalidOutput, parse_output

logger = logging.getLogger(__name__)

TASK = "explain_results"


def get_llm_provider(
    settings: LLMSettings = Depends(get_llm_settings),
) -> Optional[LLMProvider]:
    """The configured provider, or None when the feature is off or not fully configured."""
    if not settings.usable:
        return None
    return SwitchingProvider(settings) if settings.backups else OpenAICompatibleProvider(settings)


def _generate(provider: LLMProvider, request: LLMRequest, max_retries: int) -> LLMResult:
    for attempt in range(max_retries + 1):
        try:
            return provider.generate(request)
        except ProviderError as error:
            logger.warning("LLM attempt %d failed: %s", attempt + 1, type(error).__name__)
            if attempt == max_retries:
                raise
    raise AssertionError("unreachable")


def ask(
    db: Session,
    user_id: int,
    tier: str,
    task: str,
    request: LLMRequest,
    settings: LLMSettings,
    provider: LLMProvider,
) -> Tuple[Optional[LLMResult], Optional[FallbackReason]]:
    """The provider's unchecked answer within the student's budget, or why there is none."""
    if not fits_budget(db, user_id, tier, request, settings):
        return None, "budget_exceeded"
    db.commit()  # gives the connection back, because the answer can take a while
    # With backups, a second try is the next service's.
    max_retries = 0 if settings.backups else settings.max_retries
    try:
        result = _generate(provider, request, max_retries)
    except Exception as error:  # any provider failure must leave the page usable
        logger.warning("LLM provider unavailable: %s", type(error).__name__)
        return None, "provider_unavailable"
    try:
        record_usage(db, user_id, task, result)
    except SQLAlchemyError as error:
        # The student should not lose an answer because of our bookkeeping.
        db.rollback()
        logger.error("LLM usage could not be stored: %s", type(error).__name__)
    return result, None


def _try_llm(
    db: Session,
    user_id: int,
    tier: str,
    pack: EvidencePack,
    settings: LLMSettings,
    provider: Optional[LLMProvider],
) -> Tuple[Optional[ModelExplanation], Optional[FallbackReason]]:
    if not pack.known_universities:
        return None, "insufficient_evidence"
    if provider is None or not settings.usable:
        return None, "disabled"
    request = build_request(pack, settings.max_output_tokens)
    result, reason = ask(db, user_id, tier, TASK, request, settings, provider)
    if result is None:
        return None, reason
    try:
        output, reason = parse_output(result.text, pack), None
    except InvalidOutput as error:
        logger.warning("LLM output rejected: %s", error)
        output, reason = None, "invalid_output"
    logger.info(
        "LLM task=%s input_tokens=%d output_tokens=%d accepted=%s",
        TASK, result.input_tokens, result.output_tokens, output is not None,
    )
    return output, reason


def explain_results(
    db: Session,
    user_id: int,
    tier: str,
    result: QuizResultDB,
    is_full: bool,
    settings: LLMSettings,
    provider: Optional[LLMProvider],
) -> ExplainResultsOutput:
    result_id = result.id
    pack = build_evidence(db, result, is_full)
    summary, universities = deterministic.explain(pack)
    output, fallback_reason = _try_llm(db, user_id, tier, pack, settings, provider)

    if output is not None:
        summary = Statement(**output.summary.model_dump())
        by_id = {uni.university_id: uni for uni in output.universities}
        # Rank, name and missing data always come from the backend.
        universities = [
            uni if uni.university_id is None else UniversityExplanation(
                rank=uni.rank,
                university_id=uni.university_id,
                university_name=uni.university_name,
                reasons=[s.model_dump() for s in by_id[uni.university_id].reasons],
                tradeoffs=[s.model_dump() for s in by_id[uni.university_id].tradeoffs],
                missing_data=uni.missing_data,
            )
            for uni in universities
        ]

    return ExplainResultsOutput(
        quiz_result_id=result_id,
        method="llm" if output is not None else "deterministic",
        fallback_reason=fallback_reason,
        summary=summary,
        universities=universities,
        evidence=pack.evidence,
    )

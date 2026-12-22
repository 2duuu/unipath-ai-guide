"""Monthly token budget per user. Stores counts only, never prompts or answers."""
from datetime import datetime, timezone

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.db.database import LLMUsageDB
from app.llm.config import LLMSettings
from app.llm.provider import LLMRequest, LLMResult, estimate_tokens


def _now() -> datetime:
    return datetime.now(timezone.utc)


def fits_budget(
    db: Session, user_id: int, tier: str, request: LLMRequest, settings: LLMSettings
) -> bool:
    """Whether this month's usage plus the worst case for this request is within the limit."""
    used = db.query(
        func.coalesce(func.sum(LLMUsageDB.input_tokens + LLMUsageDB.output_tokens), 0)
    ).filter(
        LLMUsageDB.student_profile_id == user_id,
        LLMUsageDB.month == _now().strftime("%Y-%m"),
    ).scalar()
    reserve = estimate_tokens(request.system + request.user) + request.max_output_tokens
    return used + reserve <= settings.monthly_token_limits.get(tier, 0)


def record_usage(db: Session, user_id: int, task: str, result: LLMResult) -> None:
    now = _now()
    db.add(LLMUsageDB(
        student_profile_id=user_id,
        month=now.strftime("%Y-%m"),
        task=task,
        input_tokens=result.input_tokens,
        output_tokens=result.output_tokens,
        created_at=now.isoformat(),
    ))
    db.commit()

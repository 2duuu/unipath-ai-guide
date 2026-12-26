"""LLM-backed endpoints. All of them work without a provider."""
from typing import Optional, Union

from fastapi import APIRouter, Depends, HTTPException

from app.api.schemas import ExplainResultsRequest
from app.core.packages import PackageFeature, PackageTier, has_feature_access
from app.core.security import get_current_user_id
from app.db.database import QuizResultDB, SessionLocal, StudentProfileDB
from app.llm.config import LLMSettings, get_llm_settings
from app.llm.provider import LLMProvider
from app.llm.schemas import CriteriaExplanation, ExplainResultsOutput
from app.llm.service import explain_results, get_llm_provider
from app.quiz.v2.answers import InvalidAnswer
from app.quiz.v2.explanation import explain as explain_criteria
from app.quiz.versions import QUIZZES, CriteriaQuiz

router = APIRouter()

NOT_EXPLAINABLE = "This result cannot be explained"


# Not async: the provider call blocks, so FastAPI runs this in its thread pool.
@router.post("/api/llm/explain-results", response_model=Union[ExplainResultsOutput, CriteriaExplanation])
def explain_quiz_results(
    request: ExplainResultsRequest,
    user_id: int = Depends(get_current_user_id),
    settings: LLMSettings = Depends(get_llm_settings),
    provider: Optional[LLMProvider] = Depends(get_llm_provider),
):
    """Explain one of the current user's saved quiz results, with any package. See docs/contracts.md."""
    db = SessionLocal()
    try:
        user = db.query(StudentProfileDB).filter(StudentProfileDB.id == user_id).first()
        if not user:
            raise HTTPException(status_code=401, detail="Could not validate credentials")

        try:
            tier = PackageTier(user.package_tier or PackageTier.FREE)
        except ValueError:
            tier = PackageTier.FREE

        # Someone else's result looks exactly like a missing one.
        result = db.query(QuizResultDB).filter(
            QuizResultDB.id == request.quiz_result_id,
            QuizResultDB.student_profile_id == user_id,
        ).first()
        if not result:
            raise HTTPException(status_code=404, detail="Quiz result not found")

        # Another version's rules would explain it wrongly.
        quiz = QUIZZES.get(result.quiz_version or 1)
        if quiz is None or not quiz.explainable:
            raise HTTPException(status_code=409, detail=NOT_EXPLAINABLE)

        if isinstance(quiz, CriteriaQuiz):
            try:
                # Never with the provider, because version 2's answers are not sent to one.
                return explain_criteria(db, result)
            except InvalidAnswer:
                raise HTTPException(status_code=409, detail=NOT_EXPLAINABLE) from None

        is_full = has_feature_access(tier, PackageFeature.TRADEOFF_ANALYSIS)
        return explain_results(db, user_id, tier.value, result, is_full, settings, provider)
    finally:
        db.close()

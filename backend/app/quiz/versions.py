"""The quiz versions that exist, and which one a new quiz uses.

Decisions: docs/decisions/0016-quiz-versions.md, docs/decisions/0017-quiz-v2-questions-and-scoring.md,
docs/decisions/0020-quiz-v2-default.md
"""
import os
from dataclasses import dataclass
from typing import Any, Callable, Dict, Union

from app.domain.models import UserProfile
from app.matching.engine import MatchingEngine
from app.matching.refined_engine import RefinedMatchingEngine
from app.quiz.extended import ExtendedInterviewSystem
from app.quiz.initial import InterviewSystem

SETTING = "QUIZ_VERSION"
# For new quizzes only. Requests and rows that name no version are version 1.
DEFAULT = 2


@dataclass(frozen=True)
class QuizVersion:
    """A version built from version 1's kind of interviews and engines."""
    initial_interview: Callable[[], InterviewSystem]
    extended_interview: Callable[[UserProfile], ExtendedInterviewSystem]
    university_engine: Callable[[], MatchingEngine]
    program_engine: Callable[[], RefinedMatchingEngine]
    explainable: bool  # whether "Explain my results" knows its rules


@dataclass(frozen=True)
class CriteriaQuiz:
    """Version 2, which app/quiz/v2/service.py handles from answers to response."""
    explainable: bool


QUIZZES: Dict[int, Union[QuizVersion, CriteriaQuiz]] = {
    1: QuizVersion(
        initial_interview=InterviewSystem,
        extended_interview=ExtendedInterviewSystem,
        university_engine=MatchingEngine,
        program_engine=RefinedMatchingEngine,
        explainable=True,
    ),
    2: CriteriaQuiz(explainable=False),
}


def is_available(version: Any) -> bool:
    # bool is a subclass of int, so compare the exact type.
    return type(version) is int and version in QUIZZES


def default_quiz_version() -> int:
    """The version a new quiz uses. RuntimeError if the setting names one that does not exist."""
    value = os.getenv(SETTING, "").strip()
    if not value:
        return DEFAULT
    available = {str(version): version for version in QUIZZES}
    if value not in available:
        raise RuntimeError(
            f"{SETTING} is {value!r}, which is not an available quiz version. Available: {', '.join(available)}"
        )
    return available[value]

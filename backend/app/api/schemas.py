"""Request and response models for the HTTP API."""
import math
from typing import Annotated, Any, Dict, List, Literal, Optional

from pydantic import (
    AfterValidator, BaseModel, ConfigDict, EmailStr, Field, FiniteFloat, StrictInt, model_validator, validator,
)

from app.quiz.versions import is_available


def _available_quiz_version(version: int) -> int:
    if not is_available(version):
        raise ValueError("This quiz version is not available")
    return version


# Defaults to 1 where it is used: requests from before the quiz versions have none.
AvailableQuizVersion = Annotated[StrictInt, AfterValidator(_available_quiz_version)]


def _finite(value: Any) -> Any:
    """JSON such as 1e400 is read as infinity, which PostgreSQL cannot store and no response can hold."""
    parts = [value]
    while parts:
        part = parts.pop()
        if isinstance(part, float) and not math.isfinite(part):
            raise ValueError("Numbers must be finite")
        parts.extend(part.values() if isinstance(part, dict) else part if isinstance(part, list) else ())
    return value


Answer = Annotated[Any, AfterValidator(_finite)]


class AnswerRequest(BaseModel):
    question_id: str
    answer: Answer


class InitialQuizSubmission(BaseModel):
    answers: List[AnswerRequest]
    quiz_version: AvailableQuizVersion = 1


class ExtendedQuizSubmission(BaseModel):
    answers: List[AnswerRequest]


class FeedbackRequest(BaseModel):
    rating: int
    helpful: bool
    comments: Optional[str] = ""


class SaveQuizAttemptRequest(BaseModel):
    quiz_type: str  # "initial" or "extended"
    num_questions: int = Field(ge=-(2**63), lt=2**63)  # what the database can store
    main_match: str
    score_percentage: FiniteFloat
    matched_universities: List[str]
    quiz_answers: Dict[str, Answer]
    quiz_version: AvailableQuizVersion = 1


class ClaimPackageRequest(BaseModel):
    package_tier: str  # a value of PackageTier


class UpgradePackageRequest(BaseModel):
    new_package_tier: str
    payment_method: Optional[str] = None
    score_percentage: FiniteFloat
    matched_universities: List[str]
    quiz_answers: Dict[str, Answer]


class QuestionResponse(BaseModel):
    questions: List[Dict[str, Any]]
    quiz_version: int


class MatchResponse(BaseModel):
    profile_id: int
    match_type: str  # "university" or "program"
    matches: List[Dict[str, Any]]


class InitialMatchResponse(MatchResponse):
    # Needed for the full quiz and feedback; the plain ID gives no access.
    profile_token: str


class FullQuizResponse(MatchResponse):
    comparison: Dict[str, Any]
    # Encrypted; holds every matched program. Exports send it back.
    snapshot: str


class CriteriaMatchResponse(MatchResponse):
    """Version 2's results (docs/decisions/0017), in both quizzes."""
    scoring_version: str
    unranked: List[Dict[str, Any]]
    total: Dict[str, int]
    filtered: List[Dict[str, Any]]
    # Only in the full quiz (docs/decisions/0019)
    comparison: Optional[Dict[str, Any]]
    snapshot: Optional[str]


class InitialCriteriaMatchResponse(CriteriaMatchResponse):
    profile_token: str
    without_programs: int


ProgramId = Annotated[StrictInt, Field(ge=1, le=2**63 - 1)]


class SaveResultsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    snapshot: str = Field(min_length=1, max_length=1_500_000)


class ComparisonExportRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    format: Literal["pdf", "xlsx"]
    snapshot: str = Field(min_length=1, max_length=1_500_000)
    program_ids: Optional[List[ProgramId]] = Field(default=None, min_length=1, max_length=50)

    @model_validator(mode="after")
    def check_program_ids(self):
        if (self.format == "pdf") != (self.program_ids is not None):
            raise ValueError("program_ids is required for pdf and not allowed for xlsx")
        if self.program_ids and len(set(self.program_ids)) != len(self.program_ids):
            raise ValueError("program_ids must not repeat")
        return self


class CompareRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    program_ids: List[ProgramId] = Field(min_length=2, max_length=2)

    @model_validator(mode="after")
    def check_program_ids(self):
        if len(set(self.program_ids)) != 2:
            raise ValueError("program_ids must not repeat")
        return self


class ExplainResultsRequest(BaseModel):
    # Extra fields are rejected so a client cannot send its own scores.
    model_config = ConfigDict(extra="forbid")

    # The upper bound is the largest ID the database can hold.
    quiz_result_id: StrictInt = Field(ge=1, le=2**63 - 1)


# Authentication Models
class RegisterRequest(BaseModel):
    username: str
    email: EmailStr
    password: str
    name: Optional[str] = None
    
    @validator('username')
    def username_alphanumeric(cls, v):
        if not v.replace('_', '').replace('.', '').isalnum():
            raise ValueError('Username must be alphanumeric (can include _ and .)')
        if len(v) < 3 or len(v) > 30:
            raise ValueError('Username must be between 3 and 30 characters')
        return v
    
    @validator('password')
    def password_strength(cls, v):
        if len(v) < 8:
            raise ValueError('Password must be at least 8 characters long')
        if not any(char.isdigit() for char in v):
            raise ValueError('Password must contain at least one number')
        return v


class LoginRequest(BaseModel):
    username: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    refresh_token: str
    token_type: str = "bearer"
    user: Dict[str, Any]


class UserResponse(BaseModel):
    id: int
    username: str
    email: str
    name: Optional[str]
    is_verified: bool
    created_at: Optional[str]

"""Versioned schemas for the explain-results task (docs/contracts.md)."""
from typing import Annotated, List, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

SCHEMA_VERSION = "1"
UNKNOWN = "unknown"

FallbackReason = Literal[
    "disabled",
    "budget_exceeded",
    "provider_unavailable",
    "invalid_output",
    "insufficient_evidence",
]


class Evidence(BaseModel):
    id: str
    label: str
    value: str  # UNKNOWN when missing, never "0" or empty
    source: Optional[str] = None
    retrieved_at: Optional[str] = None
    verified: bool = False


class Statement(BaseModel):
    text: str
    evidence_ids: List[str]


class UniversityExplanation(BaseModel):
    rank: int
    university_id: Optional[int]
    university_name: str
    reasons: List[Statement]
    tradeoffs: List[Statement]
    missing_data: List[str]


class ExplainResultsOutput(BaseModel):
    schema_version: Literal["1"] = SCHEMA_VERSION
    quiz_result_id: int
    method: Literal["llm", "deterministic"]
    fallback_reason: Optional[FallbackReason]
    summary: Statement
    universities: List[UniversityExplanation]
    evidence: List[Evidence]


class ExplainedProgram(BaseModel):
    program_id: int
    program_name: str
    field: Optional[str]


class CriteriaUniversity(BaseModel):
    rank: int
    university_id: Optional[int]
    university_name: str
    status: Literal["explained", "no_longer_matches", "not_in_catalog"]
    program: Optional[ExplainedProgram]
    matches: List[str]
    mismatches: List[str]
    unknowns: List[str]
    grades: Optional[str]
    notices: List[str]
    yearly_cost_eur: Optional[float]
    sample_data: bool


class CriteriaExplanation(BaseModel):
    """For quiz version 2 (docs/decisions/0028-free-explanations.md). IDs only: the site has the words."""
    schema_version: Literal["2"]
    quiz_result_id: int
    method: Literal["deterministic"]
    universities: List[CriteriaUniversity]


# What the model must return. Strict: no missing, extra or loosely typed fields.
class _ModelOutput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class ModelStatement(_ModelOutput):
    text: Annotated[str, Field(min_length=1, max_length=600, pattern=r"\S")]
    evidence_ids: Annotated[List[str], Field(min_length=1)]


class ModelUniversity(_ModelOutput):
    university_id: int
    reasons: Annotated[List[ModelStatement], Field(max_length=6)]
    tradeoffs: Annotated[List[ModelStatement], Field(max_length=6)]


class ModelExplanation(_ModelOutput):
    summary: ModelStatement
    universities: List[ModelUniversity]

"""Convert matching-engine results into JSON-serializable dicts."""
from typing import Any, Dict, List

from app.domain.models import ProgramMatch, UniversityMatch


def serialize_university_match(match: UniversityMatch) -> Dict[str, Any]:
    """Convert UniversityMatch to JSON-serializable dict."""
    return {
        "university_name": match.university.name,
        "location": match.university.location,
        "match_score": match.match_score,
        "match_type": match.match_type,
        "reasoning": match.reasoning,
        "reasoning_translations": dict(match.reasoning_translations),
        "tuition_annual": match.university.tuition_annual,
        "acceptance_rate": match.university.acceptance_rate,
        "strong_programs": [p.value if hasattr(p, 'value') else str(p) for p in match.university.strong_programs],
        "size": match.university.size,
        "description": match.university.description,
    }


def serialize_program_match(match: ProgramMatch) -> Dict[str, Any]:
    """Convert ProgramMatch to JSON-serializable dict."""
    return {
        "program_id": match.program_id,
        "program_name": match.program_name,
        "university_name": match.university_name,
        "university_location": match.university_location,
        "degree_level": match.degree_level,
        "duration_years": match.duration_years,
        "language": match.language,
        # Not shown until the catalog records where it comes from (docs/decisions/0013).
        "tuition_annual": None,
        "match_score": match.match_score,
        "match_type": match.match_type,
        "reasoning": match.reasoning,
        "reasoning_translations": dict(match.reasoning_translations),
        "strength_rating": match.strength_rating,
        "field": match.field,
    }



def serialize_comparison_programs(matches: List[ProgramMatch]) -> List[Dict[str, Any]]:
    """ComparisonProgram entries (docs/contracts.md) for all results, best first."""
    return [
        {"rank": rank, "match_score": match.match_score, **match.comparison}
        for rank, match in enumerate(matches, start=1)
    ]

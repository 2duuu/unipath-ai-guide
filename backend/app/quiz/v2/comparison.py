"""Version 2's comparison data, for the comparison page, the PDF and the Excel file.

Contract: docs/decisions/0019-quiz-v2-comparison.md and 0042-recommendation-data-of-real-programs.md
"""
from typing import Any, Dict, Optional, Sequence

from app.matching.comparison import NOT_VERIFIED, catalog_fact, ownership_fact, web_address
from app.quiz.v2.data import ProgramData
from app.quiz.v2.scoring import Result, tuition_fee

SCHEMA_VERSION = "2"
RANKED_IN_FILE = 100
VERIFIED, OUR_READING, SAMPLE = "verified", "our_reading", "sample"
STATUS_OF_BASIS = {"official": VERIFIED, "editorial": OUR_READING}  # with a complete source

# The keys of a program in the results that its comparison repeats
FROM_RESULT = (
    "rank", "program_id", "program_name", "university_name", "field", "match_score", "coverage", "components",
    "grades", "notices", "sample_data",
)


def compare(
    answers: Dict[str, Any], results: Sequence[Result], ranked: Sequence[dict], unranked: Sequence[dict],
    shown_unranked: int, scoring_version: str,
) -> Dict[str, Any]:
    """What the snapshot holds. `ranked` and `unranked` are the entries of `results`, in the same order."""
    programs = {result.program.id: result.program for result in results}
    in_file = [*ranked[:RANKED_IN_FILE], *unranked[:shown_unranked]]
    return {
        "schema_version": SCHEMA_VERSION,
        "scoring_version": scoring_version,
        "total": len(ranked),
        "total_unranked": len(unranked),
        "in_file": {"ranked": len(ranked[:RANKED_IN_FILE]), "unranked": len(unranked[:shown_unranked])},
        "programs": [_describe(answers, programs[entry["program_id"]], entry) for entry in in_file],
    }


def shown(results: Dict[str, Any], ranked: int) -> Dict[str, Any]:
    """The part of a snapshot's results that the site shows: the best ones and all without a score."""
    split = results["in_file"]["ranked"]
    return {**results, "programs": results["programs"][:split][:ranked] + results["programs"][split:]}


def _describe(answers: Dict[str, Any], program: ProgramData, entry: Dict[str, Any]) -> Dict[str, Any]:
    return {
        **{key: entry[key] for key in FROM_RESULT},
        "university_id": program.university_id,
        "facts": _facts(answers, program),
        "official_url": web_address(program.website),
    }


def _facts(answers: Dict[str, Any], program: ProgramData) -> Dict[str, Any]:
    def detail(name: str) -> Dict[str, Any]:
        return _detail_fact(program, name, program.details.get(name))

    return {
        "city": _sourced(program, "city", program.stored_city),
        "degree_level": catalog_fact((program.degree_level or "").lower()),
        "duration_years": _sourced(program, "length_semesters", program.duration_years),
        "teaching_language": _sourced(program, "teaching_language", program.language),
        "language_level": detail("language_level"),
        "tuition_annual_eur": _detail_fact(program, "tuition_eur", tuition_fee(answers, program)),
        **{name: detail(name) for name in (
            "application_deadlines", "semester_fee_eur", "places", "bac_profiles", "extra_language")},
        "living_costs_annual_eur": detail("living_costs_eur"),
        "entrance_exam": detail("entrance_exam"),
        "state_funded": detail("state_funded"),
        "scholarship": detail("scholarship"),
        "dorm": detail("dorm"),
        "theory_practice": detail("theory_practice"),
        "class_size": detail("class_size"),
        "ownership": ownership_fact(program.ownership),
    }


def _sourced(program: ProgramData, name: str, value: Any) -> Dict[str, Any]:
    """A value of the catalog's own columns, with its source if the detail `name` is known."""
    return _detail_fact(program, name, value) if name in program.details else catalog_fact(value)


def _detail_fact(program: ProgramData, name: str, value: Any) -> Dict[str, Any]:
    """A value from the program's details, where 0 and False are known values."""
    fact = catalog_fact()
    if value is None:
        return fact
    if name in program.invented:
        return {**fact, "value": value, "status": SAMPLE}
    return {**fact, "value": value, "status": NOT_VERIFIED, **(_recorded(program, name) or {})}


def _recorded(program: ProgramData, name: str) -> Optional[Dict[str, Any]]:
    """The status and the source of a value, if the source is complete."""
    source = program.sources.get(name)
    if source is None or source.basis not in STATUS_OF_BASIS:
        return None
    recorded = {
        "source_url": web_address(source.url),
        "retrieved_at": (source.retrieved_at or "").strip(),
        "academic_year": (source.academic_year or "").strip(),
    }
    return {"status": STATUS_OF_BASIS[source.basis], **recorded} if all(recorded.values()) else None

"""The comparison data of version 2, copied by hand from docs/decisions/0019-quiz-v2-comparison.md."""
from app.db.database import SessionLocal
from tests.core.test_program_comparison import snapshot_claims

SCHEMA_VERSION = "2"
COMPARISON_KEYS = {"schema_version", "scoring_version", "total", "total_unranked", "in_file", "programs"}
# Equal to those of the same program in the results
SHARED_KEYS = {
    "rank", "program_id", "program_name", "university_name", "field", "match_score", "coverage", "components", "grades",
    "notices", "sample_data"}
COMPARED_KEYS = SHARED_KEYS | {"university_id", "facts", "official_url"}
# In the contract's order
FACTS = (
    "city degree_level duration_years teaching_language language_level tuition_annual_eur living_costs_annual_eur "
    "entrance_exam state_funded scholarship dorm theory_practice class_size ownership"
).split()

SOURCE = {"source_url": "https://example.test/fees", "retrieved_at": "2026-12-01", "academic_year": "2026-2027"}
NO_SOURCE = dict.fromkeys(SOURCE)


def fact(value, status, source=None):
    return {"value": value, "status": status, **(source or NO_SOURCE)}


UNKNOWN = fact(None, "unknown")


def assert_same_fact(found, expected):
    """Python calls True and 1 equal, a student does not."""
    assert found == expected
    assert isinstance(found["value"], bool) == isinstance(expected["value"], bool), found


def add_details(program_id, values, basis="official", **source):
    from app.db.database import ProgramDetailDB

    with SessionLocal() as db:
        db.add_all(ProgramDetailDB(program_id=program_id, name=name, value=value, basis=basis, **source)
                   for name, value in values.items())
        db.commit()


def comparison_of(body):
    assert body["comparison"] is not None, "the full quiz of version 2 returns no comparison"
    return body["comparison"]


def compared(body):
    """The compared programs by ID."""
    return {program["program_id"]: program for program in comparison_of(body)["programs"]}


def facts_of(body):
    """The facts of the only program."""
    [program] = compared(body).values()
    return program["facts"]


def results_in(token):
    """What a snapshot holds."""
    return snapshot_claims(token)["results"]

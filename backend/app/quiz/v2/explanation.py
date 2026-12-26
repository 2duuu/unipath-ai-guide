"""Explains a saved quick quiz result by version 2's rules, without AI and without any points.

Contract: docs/decisions/0028-free-explanations.md, "Version 2".
"""
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from app.db.database import QuizResultDB, UniversityDB
from app.matching.access import fit_of
from app.quiz.v2.answers import InvalidAnswer, check_answers
from app.quiz.v2.data import load_catalog
from app.quiz.v2.questions import QUICK
from app.quiz.v2.scoring import NOT_ASKED, UNKNOWN, Result, rank_programs, rank_universities, yearly_cost
from app.quiz.v2.service import describe_score


def explain(db: Session, result: QuizResultDB) -> Dict[str, Any]:
    """Today's catalog in the saved order. InvalidAnswer if the saved answers are no longer accepted."""
    if not isinstance(result.quiz_answers, dict):
        raise InvalidAnswer("quiz_answers")
    answers = check_answers(result.quiz_answers.items(), QUICK)
    ranking = rank_programs(answers, load_catalog(db).programs)
    best = {own.program.university_id: own for own, _ in rank_universities(ranking.results)}
    ids: Dict[str, int] = {}
    for id, name in db.query(UniversityDB.id, UniversityDB.name).order_by(UniversityDB.id):
        ids.setdefault(name, id)
    return {
        "schema_version": "2",
        "quiz_result_id": result.id,
        "method": "deterministic",
        "universities": [
            {"rank": rank, "university_id": ids.get(name), "university_name": name,
             **_describe(answers, name in ids, best.get(ids.get(name)))}
            for rank, name in enumerate(result.matched_universities or [], start=1)
        ],
    }


def _describe(answers: Dict[str, Any], in_catalog: bool, best: Optional[Result]) -> Dict[str, Any]:
    if best is None:
        return {
            "status": "no_longer_matches" if in_catalog else "not_in_catalog", "program": None,
            "matches": [], "mismatches": [], "unknowns": [], "grades": None, "notices": [],
            "yearly_cost_eur": None, "sample_data": False,
        }
    program, score = best.program, describe_score(best)
    status = {part.id: part.status for part in best.parts}
    cost = None if status["cost"] == NOT_ASKED else yearly_cost(answers, program)
    return {
        "status": "explained",
        "program": {
            "program_id": program.id, "program_name": program.name, "field": program.details.get("quiz_field")},
        **fit_of(score["components"]),
        "unknowns": [part.id for part in best.parts if part.status == UNKNOWN],
        "yearly_cost_eur": None if cost is None else float(cost),
        **{name: score[name] for name in ("grades", "notices", "sample_data")},
    }

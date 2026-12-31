"""Version 2's two quizzes: from checked answers to stored profile and response.

Contract: docs/decisions/0017-quiz-v2-questions-and-scoring.md, "Responses" and "Storage".
"""
from datetime import datetime
from typing import Any, Dict, Iterable, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.db.database import QuizResultDB, StudentProfileDB
from app.core.security import create_results_snapshot
from app.quiz.v2.answers import check_answers
from app.quiz.v2.comparison import compare, shown
from app.quiz.v2.data import load_catalog
from app.quiz.v2.questions import QUICK, full_definitions, full_questions, main_field
from app.quiz.v2.scoring import SCORING_VERSION, Result, rank_programs, rank_universities

VERSION = 2
SHOWN_UNIVERSITIES = 5
SHOWN_PROGRAMS = 10
SHOWN_UNRANKED = 10
RATED_PROGRAMS = 3
COURSES_PER_PROGRAM = 2

Given = Iterable[Tuple[str, Any]]
Entries = List[Dict[str, Any]]


def submit_quick(db: Session, given: Given, account_id: Optional[int]) -> Dict[str, Any]:
    """Rank universities and store the answers. The caller commits. InvalidAnswer stores nothing."""
    given = list(given)
    answers = check_answers(given, QUICK)
    catalog = load_catalog(db)
    ranking = rank_programs(answers, catalog.programs)
    entries = [_university(result, matching) for result, matching in rank_universities(ranking.results)]
    body = {
        "match_type": "university", **_lists(*_ranked_and_unranked(entries), SHOWN_UNIVERSITIES),
        "without_programs": catalog.without_programs, "filtered": ranking.filtered,
    }

    names = [match["university_name"] for match in body["matches"]]
    now = datetime.utcnow().isoformat()
    profile = StudentProfileDB(name="Anonymous", quiz_answers=answers, matched_universities=names, created_at=now)
    db.add(profile)
    db.flush()
    if account_id is not None:
        db.add(QuizResultDB(
            student_profile_id=account_id, quiz_type="initial", quiz_version=VERSION,
            main_match_field=names[0] if names else "N/A",
            compatibility_score=body["matches"][0]["match_score"] if names else 0,
            matched_universities=names,
            # As submitted, like the copy that the page saves, so that both can be deleted together.
            quiz_answers=dict(given), created_at=now, updated_at=now,
        ))
    return {"profile_id": profile.id, **body}


def get_full_questions(db: Session, profile: StudentProfileDB, language: str) -> List[Dict[str, Any]]:
    """The full quiz for the student's main field, with courses of the best programs so far."""
    answers = _quick_answers(profile)
    catalog = load_catalog(db)
    courses: Dict[str, int] = {}  # by name, because the same course twice would look like a mistake
    for result in rank_programs(answers, catalog.programs).results[:RATED_PROGRAMS]:
        limit = len(courses) + COURSES_PER_PROGRAM
        for id, name in result.program.courses:
            if len(courses) < limit:
                courses.setdefault(name, id)
    return full_questions(
        language, main_field(answers), catalog.cities, [(id, name) for name, id in courses.items()])


def submit_full(db: Session, profile: StudentProfileDB, given: Given) -> Dict[str, Any]:
    """Rank programs. The answers replace those of an earlier full quiz. The caller commits."""
    answers = _quick_answers(profile)
    catalog = load_catalog(db)
    answers.update(check_answers(given, full_definitions(main_field(answers)), catalog.cities, catalog.course_ids))
    ranking = rank_programs(answers, catalog.programs)
    profile.quiz_answers = answers
    ranked, unranked = _ranked_and_unranked([_program(result) for result in ranking.results])
    comparison = compare(answers, ranking.results, ranked, unranked, SHOWN_UNRANKED, SCORING_VERSION)
    return {
        "profile_id": profile.id, "match_type": "program",
        **_lists(ranked, unranked, SHOWN_PROGRAMS),
        "filtered": ranking.filtered,
        "comparison": shown_comparison(comparison),
        "snapshot": create_results_snapshot(comparison),
    }


def shown_comparison(results: Dict[str, Any]) -> Dict[str, Any]:
    """The comparison data in a snapshot's results, for the page."""
    return shown(results, SHOWN_PROGRAMS)


def _quick_answers(profile: StudentProfileDB) -> Dict[str, Any]:
    return {name: answer for name, answer in (profile.quiz_answers or {}).items() if name in QUICK}


def _ranked_and_unranked(entries: Entries) -> Tuple[Entries, Entries]:
    """With their ranks. The entries are in order, ranked ones first."""
    ranked = [{**entry, "rank": rank} for rank, entry in enumerate(entries, start=1) if entry["match_score"] is not None]
    return ranked, [{**entry, "rank": None} for entry in entries[len(ranked):]]


def _lists(ranked: Entries, unranked: Entries, limit: int) -> Dict[str, Any]:
    return {
        "scoring_version": SCORING_VERSION,
        "matches": ranked[:limit],
        "unranked": unranked[:SHOWN_UNRANKED],
        "total": {"ranked": len(ranked), "unranked": len(unranked)},
        # Only the full quiz has them.
        "comparison": None,
        "snapshot": None,
    }


def _location(result: Result) -> str:
    return ", ".join(filter(None, (result.program.stored_city, result.program.country_name)))


def describe_score(result: Result) -> Dict[str, Any]:
    """What universities and programs have in common."""
    return {
        "match_score": None if result.score is None else float(result.score),
        "coverage": {"known": result.known, "answered": result.answered},
        "components": [
            {"id": part.id, "group": part.group, "status": part.status,
             "points": None if part.points is None else float(part.points), "max_points": float(part.max_points)}
            for part in result.parts
        ],
        "grades": result.grades,
        "notices": list(result.notices),
        "sample_data": result.program.has_sample,
    }


def _program(result: Result) -> Dict[str, Any]:
    program = result.program
    return {
        "program_id": program.id, "program_name": program.name, "university_name": program.university_name,
        "university_location": _location(result), "degree_level": program.degree_level,
        "duration_years": program.duration_years, "language": program.language,
        "application_deadlines": program.details.get("application_deadlines"),
        "field": program.details.get("quiz_field"), **describe_score(result),
    }


def _university(best: Result, matching_programs: int) -> Dict[str, Any]:
    program = best.program
    return {
        "university_id": program.university_id, "university_name": program.university_name,
        "university_location": _location(best), "matching_programs": matching_programs,
        "best_program": {
            "program_id": program.id, "program_name": program.name, "degree_level": program.degree_level,
            "field": program.details.get("quiz_field"),
        },
        **describe_score(best),
    }

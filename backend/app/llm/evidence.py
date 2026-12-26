"""Build the evidence for a saved quiz result: validated answers, score components, catalog facts."""
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.db.database import QuizResultDB, UniversityDB
from app.db.queries import UniversityDatabaseQuery
from app.domain.models import University, UserProfile
from app.llm.schemas import UNKNOWN, Evidence
from app.matching.engine import MatchingEngine
from app.quiz.versions import QUIZZES, QuizVersion

PROFILE_FIELDS = {
    "fields_of_interest": "Fields of interest",
    "career_focus": "Career focus",
    "academic_level": "Academic level",
    "budget_level": "Budget level",
    "location_preference": "Preferred location",
    "language_preference": "Preferred teaching language",
}

# Notes for unanswered questions; they state what the scoring did instead.
_UNANSWERED = {
    "fields_of_interest": "You did not answer the question about fields of interest, so it added no points.",
    "career_focus": "You did not answer the question about career focus, so it added no points.",
    "academic_level": "You did not answer the question about academic level, so a neutral score was used.",
    "budget_level": "You did not answer the question about budget, so a neutral score was used.",
    "location_preference": "You did not answer the question about location, so it added no points.",
    "language_preference": "You did not answer the question about teaching language, so universities were not filtered by it.",
}

_MISSING_FACTS = {
    "city": "The city is not in our catalog.",
    "tuition_annual_eur": (
        "Tuition is not in our catalog, so the budget score uses a default value, not the real cost; "
        "check it with the university."
    ),
    "languages_offered": "Teaching languages are not in our catalog.",
    "avg_gpa": "The average grade of students is not in our catalog, so a default value was used for the academic score.",
}

NOT_IN_CATALOG = "This university is no longer in our catalog, so its match cannot be explained."


@dataclass
class UniversityEvidence:
    rank: int
    name: str
    university_id: Optional[int] = None  # None: no longer in the catalog
    # Component name -> (points, maximum), unrounded
    scores: Dict[str, Tuple[float, int]] = field(default_factory=dict)
    known_facts: Dict[str, bool] = field(default_factory=dict)
    missing_data: List[str] = field(default_factory=list)


@dataclass
class EvidencePack:
    answers: Dict[str, List[str]]  # validated option IDs; an empty list means unanswered
    universities: List[UniversityEvidence]
    evidence: List[Evidence]

    @property
    def known_universities(self) -> List[UniversityEvidence]:
        return [uni for uni in self.universities if uni.university_id is not None]


def _build_profile(quiz: QuizVersion, quiz_answers: Any) -> UserProfile:
    """Rebuild the profile. Values that are not known option IDs are dropped by the quiz."""
    interview = quiz.initial_interview()
    if isinstance(quiz_answers, dict):
        for question_id in (question["id"] for question in interview.get_interview_questions()):
            answer = quiz_answers.get(question_id)
            if answer is None:
                continue
            text = ",".join(str(a) for a in answer) if isinstance(answer, list) else str(answer)
            interview.process_response(question_id, text)
    return interview.get_profile()


def _option_ids(value: Any) -> List[str]:
    if not value:
        return []
    values = value if isinstance(value, list) else [value]
    return [getattr(item, "value", str(item)) for item in values]


def score_components(
    engine: MatchingEngine, profile: UserProfile, university: University
) -> Dict[str, Tuple[float, int]]:
    """Points per component, using the production scoring functions.

    Mirrors the weights in MatchingEngine.calculate_match_score, which returns only the
    total. Tests check that the components sum to that total.
    """
    chosen = set(_option_ids(profile.fields_of_interest))
    offered = set(_option_ids(university.strong_programs))
    return {
        "academic": (engine._score_academic_level(profile, university) * 30, 30),
        "fields": (len(chosen & offered) / len(chosen) * 30 if chosen else 0.0, 30),
        "budget": (engine._score_budget_level(profile, university) * 20, 20),
        "career": (
            engine._score_career_focus(profile.career_focus, university) * 10
            if profile.career_focus else 0.0,
            10,
        ),
        "location": (
            engine._score_location_preference(profile.location_preference, university) * 10
            if profile.location_preference else 0.0,
            10,
        ),
        "total": (engine.calculate_match_score(profile, university)[0], 100),
    }


_SCORE_LABELS = {
    "academic": "Academic level score",
    "fields": "Fields of interest score",
    "budget": "Budget score",
    "career": "Career focus score",
    "location": "Location score",
    "total": "Total match score",
}


def _catalog_facts(row: UniversityDB) -> Dict[str, Tuple[str, Optional[str]]]:
    # The engine falls back from tuition_annual_eur to tuition_eu in the same way.
    tuition = row.tuition_annual_eur or row.tuition_eu
    if tuition is None:
        tuition = row.tuition_annual_eur
    languages = row.languages_offered if isinstance(row.languages_offered, list) else []
    return {
        "city": ("City", row.city or None),
        "tuition_annual_eur": ("Annual tuition (EUR)", None if tuition is None else str(tuition)),
        "languages_offered": ("Teaching languages", ", ".join(map(str, languages)) or None),
        "avg_gpa": ("Average GPA (0-4 scale)", f"{row.avg_gpa:g}" if row.avg_gpa else None),
    }


# The points that every package shows (docs/decisions/0028-free-explanations.md)
_OPEN_SCORES = ("fields", "total")


def build_evidence(db: Session, result: QuizResultDB, is_full: bool) -> EvidencePack:
    """Without the full comparison, the points of the other parts are not in the evidence."""
    quiz = QUIZZES[result.quiz_version or 1]
    profile = _build_profile(quiz, result.quiz_answers)
    answers = {name: _option_ids(getattr(profile, name)) for name in PROFILE_FIELDS}
    evidence = [
        Evidence(id=f"profile.{name}", label=label, value=", ".join(answers[name]) or UNKNOWN)
        for name, label in PROFILE_FIELDS.items()
    ]
    unanswered = [_UNANSWERED[name] for name in PROFILE_FIELDS if not answers[name]]

    universities: List[UniversityEvidence] = []
    engine = quiz.university_engine()
    try:
        for rank, name in enumerate(result.matched_universities or [], start=1):
            uni = UniversityEvidence(rank=rank, name=str(name))
            universities.append(uni)
            row = db.query(UniversityDB).filter(UniversityDB.name == uni.name).first()
            if row is None:
                uni.missing_data.append(NOT_IN_CATALOG)
                continue

            uni.university_id = row.id
            uni.scores = score_components(engine, profile, engine.db_query._convert_to_model(row))
            for component, (points, maximum) in uni.scores.items():
                if not is_full and component not in _OPEN_SCORES:
                    continue
                evidence.append(Evidence(
                    id=f"uni.{row.id}.score.{component}",
                    label=_SCORE_LABELS[component],
                    value=f"{round(points, 1):g} / {maximum}",
                ))
            for fact, (label, value) in _catalog_facts(row).items():
                uni.known_facts[fact] = value is not None
                if value is None:
                    uni.missing_data.append(_MISSING_FACTS[fact])
                evidence.append(Evidence(
                    id=f"uni.{row.id}.fact.{fact}", label=label, value=value or UNKNOWN,
                ))
            uni.missing_data.extend(unanswered)
    finally:
        engine.close()
    return EvidencePack(answers=answers, universities=universities, evidence=evidence)

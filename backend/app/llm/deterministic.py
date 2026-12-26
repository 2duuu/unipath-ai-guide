"""Explanations built directly from score components, without an LLM."""
from typing import List, Tuple

from app.llm.evidence import EvidencePack, UniversityEvidence
from app.llm.schemas import Statement, UniversityExplanation


def _explain(pack: EvidencePack, uni: UniversityEvidence) -> Tuple[List[Statement], List[Statement]]:
    prefix = f"uni.{uni.university_id}"
    available = {item.id for item in pack.evidence}  # not the points that the package does not include
    reasons: List[Statement] = []
    tradeoffs: List[Statement] = []

    def add(target: List[Statement], text: str, *evidence_ids: str) -> None:
        target.append(Statement(text=text, evidence_ids=[id for id in evidence_ids if id in available]))

    def share(component: str) -> float:
        points, maximum = uni.scores[component]
        return points / maximum

    # An unanswered question or missing fact gives a default score, which explains nothing.
    if pack.answers["fields_of_interest"]:
        cited = (f"{prefix}.score.fields", "profile.fields_of_interest")
        if share("fields") >= 0.999:
            add(reasons, "Our catalog lists programs here in all the fields you chose.", *cited)
        elif share("fields") > 0:
            add(reasons, "Our catalog lists programs here in some of the fields you chose.", *cited)
            add(tradeoffs, "Not every field you chose has a program listed here in our catalog.", *cited)
        else:
            add(tradeoffs, "Our catalog does not list programs here in the fields you chose.", *cited)

    if pack.answers["academic_level"] and uni.known_facts["avg_gpa"]:
        cited = (f"{prefix}.score.academic", "profile.academic_level", f"{prefix}.fact.avg_gpa")
        if share("academic") >= 0.8:
            add(reasons, "The academic level you described is close to the average in our catalog.", *cited)
        else:
            add(tradeoffs, "The academic level you described differs from the average in our catalog.", *cited)

    if pack.answers["budget_level"] and uni.known_facts["tuition_annual_eur"]:
        cited = (f"{prefix}.score.budget", "profile.budget_level", f"{prefix}.fact.tuition_annual_eur")
        if pack.answers["budget_level"] == ["no_limit"]:
            add(reasons, "You set no budget limit, so tuition did not lower this match.", *cited)
        elif share("budget") >= 0.999:
            add(reasons, "The tuition in our catalog is within the budget you chose.", *cited)
        else:
            add(tradeoffs, "The tuition in our catalog is above the budget you chose.", *cited)

    if pack.answers["career_focus"] and pack.answers["career_focus"] != ["undecided"]:
        cited = (f"{prefix}.score.career", "profile.career_focus")
        if share("career") >= 0.999:
            # Not "suits your goals": the engine only looks for keywords.
            add(
                reasons,
                "Its name or description in our catalog contains a keyword we use for your career focus.",
                *cited,
            )
        else:
            add(
                tradeoffs,
                "Its name and description in our catalog do not contain the keywords we use for your career focus.",
                *cited,
            )

    if pack.answers["location_preference"] and pack.answers["location_preference"] != ["no_preference"]:
        cited = (f"{prefix}.score.location", "profile.location_preference")
        if share("location") >= 0.999:
            add(reasons, "It is in the region where you want to study.", *cited)
        else:
            add(tradeoffs, "It is outside the region where you want to study.", *cited)

    return reasons, tradeoffs


def explain(pack: EvidencePack) -> Tuple[Statement, List[UniversityExplanation]]:
    universities = []
    for uni in pack.universities:
        reasons, tradeoffs = _explain(pack, uni) if uni.university_id is not None else ([], [])
        universities.append(UniversityExplanation(
            rank=uni.rank,
            university_id=uni.university_id,
            university_name=uni.name,
            reasons=reasons,
            tradeoffs=tradeoffs,
            missing_data=uni.missing_data,
        ))

    if pack.known_universities:
        summary = Statement(
            text=(
                "These universities are listed in the order from your saved result. The score "
                "shows how well each one matches the preferences you gave in the quiz."
            ),
            evidence_ids=[
                f"uni.{uni.university_id}.score.total" for uni in pack.known_universities
            ],
        )
    else:
        summary = Statement(
            text=(
                "This saved result has no university that is still in our catalog, so there is "
                "nothing to explain. You can take the quiz again for new matches."
            ),
            evidence_ids=[],
        )
    return summary, universities

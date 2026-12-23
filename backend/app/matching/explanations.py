"""
"Why this match" explanations in English and Romanian.

The matching engines record why a university or program matched as reason
codes with parameters. Explanation renders them; its string value is the
English text, exactly as the engines produced it before, so stored results,
the PDF report and existing callers see no change. Scores and match types are
computed separately and never depend on this module.

Catalog names (programs, courses) are inserted as plain values, never used as
format templates. Student preference values reuse the quiz's Romanian labels.
Decision: docs/decisions/0003-translated-match-explanations.md
"""
from __future__ import annotations

from typing import Any, Callable, Dict, List, Sequence, Tuple

from app.quiz.translations import RO as QUIZ_RO

DEFAULT_LANGUAGE = "en"
SUPPORTED_LANGUAGES = ("en", "ro")

Reason = Tuple[str, Dict[str, Any]]
Phrase = Callable[[Dict[str, Any]], str]


def _words(value: str) -> str:
    return str(value).replace("_", " ")


def _ro_label(question_id: str, value: str) -> str:
    return QUIZ_RO[question_id]["labels"].get(value, _words(value))


def _ro_count(n: int, one: str, other: str) -> str:
    """1 curs, 2-19 cursuri, 20 de cursuri (101-119 without "de", 120+ with it)."""
    if n == 1:
        return f"{n} {one}"
    rest = abs(n) % 100
    return f"{n} de {other}" if (rest == 0 and n != 0) or rest >= 20 else f"{n} {other}"


STUDY_PREFERENCES: Dict[str, Dict[str, str]] = {
    "en": {
        "theoretical": "theory",
        "practical": "practical study",
        "balanced": "a mix of theory and practice",
    },
    "ro": {
        "theoretical": "teorie",
        "practical": "studiul practic",
        "balanced": "un echilibru între teorie și practică",
    },
}

PHRASES: Dict[str, Dict[str, Phrase]] = {
    "en": {
        "strong_academic_match": lambda p: "strong academic match",
        "good_academic_fit": lambda p: "good academic fit",
        "academic_reach": lambda p: "academic reach",
        "excellent_academic_match": lambda p: "excellent academic match",
        "academic_stretch": lambda p: "academic stretch",
        "strong_programs": lambda p: "strong programs in " + ", ".join(_words(f).title() for f in p["fields"]),
        "within_budget": lambda p: "within budget",
        "slightly_over_budget": lambda p: "slightly over budget",
        "over_budget": lambda p: "over budget",
        "over_budget_by": lambda p: f"€{p['amount']:,} over budget",
        "career_goals": lambda p: f"aligns with {_words(p['career'])} goals",
        "location_preference": lambda p: f"matches {_words(p['location'])} preference",
        "perfect_match_for": lambda p: "perfect match for " + str(p["program"]),
        "strong_fit_for": lambda p: "strong fit for " + str(p["field"]),
        "high_interest_course": lambda p: "you expressed high interest in " + str(p["course"]),
        "high_interest_courses": lambda p: f"you expressed high interest in {p['count']} courses",
        "moderate_interest_courses": lambda p: f"moderate interest in {p['count']} course(s)",
        "some_interest": lambda p: "some interest shown",
        "learning_preferences": lambda p: "matches your learning preferences",
        "study_preference": lambda p: "matches your preference for " + STUDY_PREFERENCES["en"][p["style"]],
        "study_preference_mismatch": lambda p: "may not match how you like to study",
        "interdisciplinary_interests": lambda p: "matches your interdisciplinary interests",
        "international_goals": lambda p: "aligns with your international work goals",
        "geographic_mismatch": lambda p: "may not match your geographic preferences",
    },
    "ro": {
        "strong_academic_match": lambda p: "potrivire academică foarte bună",
        "good_academic_fit": lambda p: "potrivire academică bună",
        "academic_reach": lambda p: "o provocare academică",
        "excellent_academic_match": lambda p: "potrivire academică excelentă",
        "academic_stretch": lambda p: "un pas academic ambițios",
        "strong_programs": lambda p: "programe puternice în "
        + ", ".join(_ro_label("fields_of_interest", f) for f in p["fields"]),
        "within_budget": lambda p: "în limita bugetului",
        "slightly_over_budget": lambda p: "puțin peste buget",
        "over_budget": lambda p: "peste buget",
        "over_budget_by": lambda p: f"cu {p['amount']:,} € peste buget".replace(",", "."),
        "career_goals": lambda p: f"se potrivește cu obiectivul tău ({_ro_label('career_focus', p['career'])})",
        "location_preference": lambda p: "corespunde preferinței tale de locație ("
        + _ro_label("location_preference", p["location"]) + ")",
        "perfect_match_for": lambda p: "potrivire perfectă pentru " + str(p["program"]),
        "strong_fit_for": lambda p: "potrivire bună pentru domeniul "
        + QUIZ_RO["fields_of_interest"]["labels"].get(str(p["field"]), str(p["field"])),
        "high_interest_course": lambda p: "ai arătat un interes mare pentru " + str(p["course"]),
        "high_interest_courses": lambda p: "ai arătat un interes mare pentru "
        + _ro_count(p["count"], "curs", "cursuri"),
        "moderate_interest_courses": lambda p: "interes moderat pentru " + _ro_count(p["count"], "curs", "cursuri"),
        "some_interest": lambda p: "un oarecare interes",
        "learning_preferences": lambda p: "se potrivește cu felul în care preferi să înveți",
        "study_preference": lambda p: "se potrivește cu preferința ta pentru "
        + STUDY_PREFERENCES["ro"][p["style"]],
        "study_preference_mismatch": lambda p: "s-ar putea să nu se potrivească cu felul în care preferi să studiezi",
        "interdisciplinary_interests": lambda p: "se potrivește cu interesele tale interdisciplinare",
        "international_goals": lambda p: "se potrivește cu planurile tale de a lucra în străinătate",
        "geographic_mismatch": lambda p: "s-ar putea să nu corespundă preferințelor tale geografice",
    },
}

INTROS: Dict[str, Dict[str, Callable[[str], str]]] = {
    "en": {
        "school": lambda match_type: f"This is a {match_type} school.",
        "program": lambda match_type: f"This is a {match_type} program.",
    },
    "ro": {
        "school": lambda match_type: {
            "safety": "Aceasta este o universitate sigură.",
            "target": "Aceasta este o universitate țintă.",
            "reach": "Aceasta este o universitate ambițioasă.",
        }.get(match_type, "Aceasta este o universitate potrivită pentru tine."),
        "program": lambda match_type: {
            "safety": "Acesta este un program sigur.",
            "target": "Acesta este un program țintă.",
            "reach": "Acesta este un program ambițios.",
        }.get(match_type, "Acesta este un program potrivit pentru tine."),
    },
}

# Example parameters for every reason code (used by the tests).
SAMPLE_PARAMS: Dict[str, Dict[str, Any]] = {
    "strong_academic_match": {},
    "good_academic_fit": {},
    "academic_reach": {},
    "excellent_academic_match": {},
    "academic_stretch": {},
    "strong_programs": {"fields": ["engineering", "business"]},
    "within_budget": {},
    "slightly_over_budget": {},
    "over_budget": {},
    "over_budget_by": {"amount": 3200},
    "career_goals": {"career": "industry"},
    "location_preference": {"location": "romania"},
    "perfect_match_for": {"program": "Computer Science"},
    "strong_fit_for": {"field": "engineering"},
    "high_interest_course": {"course": "Algorithms"},
    "high_interest_courses": {"count": 3},
    "moderate_interest_courses": {"count": 2},
    "some_interest": {},
    "learning_preferences": {},
    "study_preference": {"style": "practical"},
    "study_preference_mismatch": {},
    "interdisciplinary_interests": {},
    "international_goals": {},
    "geographic_mismatch": {},
}


def _render(kind: str, match_type: str, reasons: Sequence[Reason], language: str) -> str:
    if language not in SUPPORTED_LANGUAGES:
        language = DEFAULT_LANGUAGE
    intro = INTROS[language][kind](match_type)
    parts = [PHRASES[language][code](params) for code, params in reasons]
    if not parts:
        return intro
    body = ", ".join(parts)
    if language != DEFAULT_LANGUAGE:
        # English keeps its original lower-case style; Romanian reads as a sentence.
        body = body[0].upper() + body[1:]
    return f"{intro} {body}"


class Explanation(str):
    """English explanation text that can also render itself in other languages."""

    kind: str
    match_type: str
    reasons: List[Reason]

    def __new__(cls, kind: str, match_type: str, reasons: Sequence[Reason]):
        if kind not in INTROS[DEFAULT_LANGUAGE]:
            raise ValueError(f"Unknown explanation kind: {kind!r}")
        normalized = [(code, dict(params or {})) for code, params in reasons]
        for code, _ in normalized:
            if code not in PHRASES[DEFAULT_LANGUAGE]:
                raise ValueError(f"Unknown reason code: {code!r}")
        obj = super().__new__(cls, _render(kind, match_type, normalized, DEFAULT_LANGUAGE))
        obj.kind = kind
        obj.match_type = match_type
        obj.reasons = normalized
        return obj

    def render(self, language: str) -> str:
        return _render(self.kind, self.match_type, self.reasons, language)

    def translations(self) -> Dict[str, str]:
        return {language: self.render(language) for language in SUPPORTED_LANGUAGES}


def translations_of(reasoning: Any) -> Dict[str, str]:
    """Translations for an engine explanation; {} for a plain string."""
    return reasoning.translations() if isinstance(reasoning, Explanation) else {}

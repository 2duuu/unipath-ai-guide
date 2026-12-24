"""Checks version 2's answers. Invalid ones are refused, never corrected or ignored.

Contract: docs/decisions/0017-quiz-v2-questions-and-scoring.md, "Question format".
"""
import re
from typing import Any, Collection, Dict, Iterable, Optional, Tuple

from app.quiz.v2.questions import (
    COURSE_PREFIX, COURSE_RATINGS, GRADE_RANGES, LEVELS, MAX_TEXT_LENGTH, NOT_SURE, Definition,
)

_COURSE_ID = re.compile(rf"{COURSE_PREFIX}([1-9][0-9]{{0,17}})")


class InvalidAnswer(ValueError):
    """Names the question. Never holds the answer, which is private."""

    def __init__(self, question_id: str):
        super().__init__("Invalid answer")
        self.question_id = question_id


def check_answers(
    given: Iterable[Tuple[str, Any]],
    questions: Dict[str, Definition],
    cities: Collection[str] = (),
    course_ids: Collection[int] = (),
) -> Dict[str, Any]:
    """The answered questions as {question ID: answer}. InvalidAnswer if anything is wrong."""
    answers: Dict[str, Any] = {}
    seen = set()
    for question_id, answer in given:
        if question_id in seen:
            raise InvalidAnswer(question_id)
        seen.add(question_id)
        definition = questions.get(question_id)
        if definition is None:
            if course_id(question_id) not in course_ids:
                raise InvalidAnswer(question_id)
            definition = Definition("choice", COURSE_RATINGS)
        if answer is None or answer == []:
            continue
        try:
            checked = _CHECKS[definition.type](answer, definition, cities)
        except (ValueError, TypeError, KeyError):
            # Without the cause, which could hold the answer
            raise InvalidAnswer(question_id) from None
        if checked is not None:
            answers[question_id] = checked
    return answers


def course_id(question_id: str) -> Optional[int]:
    match = _COURSE_ID.fullmatch(question_id)
    return int(match[1]) if match else None


def _require(condition: bool) -> None:
    if not condition:
        raise ValueError


def _options(answer: Any, allowed: Collection[str], maximum: Optional[int] = None) -> list:
    """A list of different allowed options."""
    _require(isinstance(answer, list) and all(isinstance(option, str) for option in answer))
    _require(set(answer) <= set(allowed) and len(set(answer)) == len(answer))
    _require(maximum is None or len(answer) <= maximum)
    return answer


def _keys(answer: Any, *allowed: str) -> dict:
    """An object with only the allowed keys. A null value is like a missing one."""
    _require(isinstance(answer, dict) and set(answer) <= set(allowed))
    return {key: value for key, value in answer.items() if value is not None}


def _choice(answer: Any, definition: Definition, _cities) -> Optional[str]:
    _options([answer], definition.options)
    return None if answer == NOT_SURE else answer


def _multiple_choice(answer: Any, definition: Definition, _cities) -> Optional[list]:
    _options(answer, definition.options, definition.max_selections)
    _require(len(answer) == 1 or not set(answer) & set(definition.exclusive))
    return None if answer == [NOT_SURE] else answer


def _text(answer: Any, _definition, _cities) -> Optional[str]:
    _require(isinstance(answer, str))
    answer = answer.strip()
    _require(len(answer) <= MAX_TEXT_LENGTH)
    return answer or None


def _fields(answer: Any, definition: Definition, _cities) -> Optional[dict]:
    answer = _keys(answer, "options", "main")
    options = _options(answer["options"], definition.options, definition.max_selections)
    if "main" in answer:
        _require(answer["main"] in options)
    else:
        _require(len(options) <= 1)
    return answer if options else None


def _grades(answer: Any, _definition, _cities) -> dict:
    answer = _keys(answer, "diploma", "range")
    ranges = GRADE_RANGES[answer["diploma"]]
    if ranges:
        _require(answer["range"] in ranges)
    else:
        _require("range" not in answer)
    return answer


def _languages(answer: Any, definition: Definition, _cities) -> list:
    _require(isinstance(answer, list))
    entries = [_keys(entry, "language", "level") for entry in answer]
    _options([entry["language"] for entry in entries], definition.options, definition.max_selections)
    _require(all(entry["level"] in LEVELS for entry in entries))
    return entries


def _place(answer: Any, definition: Definition, cities) -> Optional[dict]:
    answer = _keys(answer, "kind", "cities")
    _options([answer["kind"]], definition.options)
    if answer["kind"] == "cities":
        return answer if _options(answer.get("cities", []), cities) else None
    _require("cities" not in answer)
    return answer


_CHECKS = {
    "choice": _choice, "multiple_choice": _multiple_choice, "text": _text, "fields": _fields,
    "grades": _grades, "languages": _languages, "place": _place,
}

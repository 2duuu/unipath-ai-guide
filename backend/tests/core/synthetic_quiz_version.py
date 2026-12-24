"""A second, synthetic quiz version for tests of the version switch itself.

Contract: docs/decisions/0016-quiz-versions.md. Its questions, scores and reading of answers
all differ from version 1, so a test can see which version handled a request. Its number is far
from the real versions.
"""
from dataclasses import replace

from app.matching.engine import MatchingEngine
from app.matching.refined_engine import RefinedMatchingEngine
from app.quiz.extended import ExtendedInterviewSystem
from app.quiz.initial import InterviewSystem

SECOND = 99
QUICK_QUESTION, FULL_QUESTION = "synthetic_v2_field", "synthetic_v2_specialization"
# Version 1 cannot give these scores to the programs and universities of the tests.
UNIVERSITY_SCORE, PROGRAM_SCORE = 12.5, 23.5


def _question(question_id, kind, field, options):
    return {
        "id": question_id, "question": f"Synthetic question {question_id}?", "type": kind, "field": field,
        "options": options, "descriptions": {option: f"Synthetic {option}" for option in options},
    }


class SecondInterview(InterviewSystem):
    def get_interview_questions(self):
        return [_question(QUICK_QUESTION, "multiple_choice", "fields_of_interest", ["stem", "business"])]


class SecondFullInterview(ExtendedInterviewSystem):
    def get_extended_questions(self):
        return [_question(FULL_QUESTION, "choice", "specialization", ["synthetic"])]

    def get_course_interest_questions(self, max_courses=15):
        return []


class SecondUniversityEngine(MatchingEngine):
    def calculate_match_score(self, profile, university):
        _, match_type, reasoning = super().calculate_match_score(profile, university)
        return UNIVERSITY_SCORE, match_type, reasoning


class SecondProgramEngine(RefinedMatchingEngine):
    def calculate_program_score(self, *args, **kwargs):
        _, match_type, reasoning = super().calculate_program_score(*args, **kwargs)
        return PROGRAM_SCORE, match_type, reasoning


def register_second_version(monkeypatch, **changes):
    """Make the synthetic version available for one test."""
    # Imported here so that a missing module fails the tests, not their collection.
    from app.quiz import versions

    second = replace(versions.QUIZZES[1], **{
        "initial_interview": SecondInterview, "extended_interview": SecondFullInterview,
        "university_engine": SecondUniversityEngine, "program_engine": SecondProgramEngine,
        "explainable": False, **changes,
    })
    monkeypatch.setitem(versions.QUIZZES, SECOND, second)

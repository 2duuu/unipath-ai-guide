"""Saved quiz attempts carry an English, user-visible label."""
from app.api.routes.quiz import quiz_attempt_label


def test_initial_quiz_label_is_english():
    assert quiz_attempt_label("initial") == "Quick quiz"


def test_extended_quiz_label_is_english():
    assert quiz_attempt_label("extended") == "Full quiz"


def test_unknown_quiz_type_falls_back_to_full_quiz_label():
    # Mirrors the previous behaviour: anything that is not "initial" was a full quiz.
    assert quiz_attempt_label("something-else") == "Full quiz"

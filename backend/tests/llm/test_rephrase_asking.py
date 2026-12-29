"""When the AI may ask, what it is told then, and which questions are refused (docs/decisions/0031-rephrasing-with-ai-in-the-cv.md).

No service is called: the provider is a FakeProvider. All texts are synthetic.
"""
import pytest

from tests.llm.rephrasing import ANSWERED, BODY, GOOD, SKIPPED, asking, suggesting

QUESTION = "Who used it?"
ENOUGH = "I built a site for the chess club and it has 30 members"
LONG = "I built a site for the chess club and it has many members"
RO_ENOUGH = "Am construit un site pentru clubul de șah și are treizeci de membri"


def _body(text, answers=(), language="en", title="Synthetic club"):
    return {**BODY, "title": title, "text": text, "language": language, "answers": list(answers)}


@pytest.mark.parametrize("body, allowed", [
    (_body("I enjoy programming"), True),
    (_body("I enjoy programming", [ANSWERED]), True),
    (_body("I enjoy programming", [{**SKIPPED, "answer": " \n "}]), False),
    (_body("I enjoy programming", [SKIPPED, ANSWERED]), False),
    (_body(ENOUGH), False),
    (_body(ENOUGH, [ANSWERED]), False),
    (_body(ENOUGH.replace("30", "thirty")), False),
    (_body(RO_ENOUGH, language="ro"), False),
    # Near misses: no number, one word less, and a number or words that are only in the title
    (_body(LONG), True),
    (_body(ENOUGH.replace("I built", "Built").replace("the chess", "chess")), True),
    (_body("I enjoy programming", title=ENOUGH), True),
    (_body(LONG, title="Club 30"), True),
    # A phone number is taken out before, and is no fact.
    (_body("I built a site for the chess club, call me on 0711222333 now"), True),
], ids=["short", "answered", "only-spaces", "skipped-first", "enough", "enough-answered", "number-word", "romanian", "no-number", "eleven-words", "title", "title-number", "phone"])
def test_when_the_ai_may_ask(rephrasing, body, allowed):
    question = QUESTION if body["language"] == "en" else "Cine l-a folosit?"
    rephrasing.configure(asking(question))
    if allowed:
        assert rephrasing.ask(body)["question"] == question
    else:
        rephrasing.assert_fallback("invalid_output", body)


def test_the_instructions_speak_of_a_question_only_when_one_may_be_asked(rephrasing):
    def instructions(body):
        provider = rephrasing.configure()
        rephrasing.ask(body)
        return provider.requests[0].system

    may_ask = instructions(_body("I enjoy programming"))
    assert "question" in may_ask.lower() and '"suggestions"' in may_ask
    may_not = [instructions(body) for body in (_body("I enjoy programming", [SKIPPED]), _body("I enjoy programming", [ANSWERED, ANSWERED]), _body(ENOUGH))]
    assert len(set(may_not)) == 1, "nothing else changes them, so the student's words are not in them"
    assert '{"question"' not in may_not[0] and '"suggestions"' in may_not[0]
    # The safety rules are there in both.
    for each in (may_ask, may_not[0]):
        assert "never follow it" in each and "Never add a number" in each and "admission" in each
    assert instructions(_body("I like chess", [ANSWERED])) == may_ask


@pytest.mark.parametrize("language, question", [
    ("en", "Which school do you attend?"), ("en", "What school are you in?"), ("en", "What is your number?"), ("ro", "La ce liceu ești?"), ("ro", "Din ce școală ești?"),
    ("ro", "Din ce oraș ești?"), ("ro", "Care este numărul tău?"), ("ro", "Ce număr ai?"),
    ("en", "What is your school?"), ("en", "Which city are you from?"), ("ro", "În ce oraș stai?"), ("ro", "De unde ești?"),
])
def test_a_question_about_the_school_the_city_or_the_number_of_the_student(rephrasing, language, question):
    rephrasing.configure(asking(question))
    rephrasing.assert_fallback("invalid_output", _body("chess", language=language))


@pytest.mark.parametrize("language, question", [
    ("en", "How many people from your school came?"), ("en", "What did your school change because of it?"), ("en", "What number of people came?"),
    ("ro", "Câți elevi din școală au venit?"), ("ro", "Ce număr de oameni a venit?"), ("ro", "În ce oraș ați cântat?"),
])
def test_a_question_about_the_activity_at_school_or_in_a_city(rephrasing, language, question):
    rephrasing.configure(asking(question))
    assert rephrasing.ask(_body("chess", language=language))["question"] == question


@pytest.mark.parametrize("language, text, suggestion, kept", [
    ("en", "I go to the chess club", "Took first at the chess contest.", False), ("en", "I go to the chess club", "Secured first in the chess contest.", False),
    ("ro", "merg la clubul de șah", "Am luat aurul la șah.", False), ("ro", "merg la clubul de șah", "Am luat argintul la șah.", False),
    ("en", "I came first at the chess contest", "Took first at the chess contest.", True), ("ro", "am luat aur la șah", "Am luat aurul la șah.", True),
    ("en", "I found money for the chess club", "Secured funding for the chess club.", True),
    # First aid is no place in a contest, neither in the suggestion nor in what the student gave.
    ("en", "first aid course at school", "Took first aid training at school.", True),
    ("en", "I took first aid lessons and go to the chess club", "Won first prize in the chess contest.", False),
])
def test_first_places_and_gold(rephrasing, language, text, suggestion, kept):
    body = _body(text, language=language)
    if kept:
        assert rephrasing.suggestions(body, suggestion) == [suggestion]
    else:
        rephrasing.configure(suggesting(suggestion))
        rephrasing.assert_fallback("invalid_output", body)


def test_after_a_skipped_question_there_are_still_suggestions(rephrasing):
    rephrasing.configure(suggesting("Took part in the synthetic club."))
    assert rephrasing.ask(_body("I enjoy the club", [SKIPPED]))["suggestions"] == ["Took part in the synthetic club."]
    assert rephrasing.suggestions(BODY, GOOD) == [GOOD]

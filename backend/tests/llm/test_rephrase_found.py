"""Defects found while verifying the rephrasing (docs/decisions/0031-rephrasing-with-ai-in-the-cv.md), each with near misses. All texts are synthetic."""
import pytest

from tests.llm.rephrasing import ANSWERED, BODY, RO_BODY, TRAINING, asking, suggesting, user_text


@pytest.mark.parametrize("dash", ["\u2010", "\u2011", "\u2012", "\u2013", "\u2014"], ids=["hyphen", "no-break", "figure", "en", "em"])
@pytest.mark.parametrize("where", ["title", "text", "answer"])
def test_a_phone_number_with_a_typographic_dash_is_not_sent(rephrasing, where, dash):
    """A phone or a word processor writes them by itself."""
    provider = rephrasing.configure()
    typed = f"Call 0711{dash}222{dash}333 now"
    rephrasing.ask({**BODY, "answers": [{**ANSWERED, "answer": typed}]} if where == "answer" else {**BODY, where: typed})
    assert "Call [phone] now" in user_text(provider.requests[0])


def test_every_suggestion_can_be_saved_in_the_cv(rephrasing):
    rephrasing.configure(suggesting("Built\ta site for the chess club."))
    for suggestion in rephrasing.ask()["suggestions"]:
        entry = {"title": "", "place": "", "start": "", "end": "", "details": suggestion}
        response = rephrasing.owner.send("PUT", f"{TRAINING}/cv/activities", {"content": [entry], "revision": None})
        assert response.status_code == 200, response.text


@pytest.mark.parametrize("body, question", [
    (RO_BODY, "Care este numărul tău de telefon?"), (BODY, "What is your mobile number?"), (BODY, "What is your surname?"), (RO_BODY, "Care este prenumele tău?"),
    (BODY, "How old were you when you started?"), (BODY, "At what age did you start?"), (RO_BODY, "Câți ani aveai când ai început?"), (RO_BODY, "La ce vârstă ai început?"),
    (RO_BODY, "Pe ce stradă locuiești?"), (RO_BODY, "Cum stai cu sănătatea?"), (RO_BODY, "Cât câștigă mama ta?"),
])
def test_other_forms_of_a_private_question(rephrasing, body, question):
    rephrasing.configure(asking(question))
    rephrasing.assert_fallback("invalid_output", {**body, "answers": []})


@pytest.mark.parametrize("text, suggestion", [
    ("am fost acceptată în echipa de robotică și am învățat să programez", "Am fost acceptată în echipa de robotică, unde am învățat să programez."),
    ("am fost admis în corul școlii și am învățat să cânt", "Am fost admis în corul școlii, unde am învățat să cânt."),
    ("am acceptat să fiu casier la târgul școlii", "La târgul școlii am acceptat să fiu casier."),
    ("am ajutat colegii mai mici să se pregătească pentru admiterea la liceu", "Am pregătit colegii mai mici, ca să ia admiterea la liceu."),
])
def test_what_the_student_did_is_no_promise_of_admission(rephrasing, text, suggestion):
    assert rephrasing.suggestions({**RO_BODY, "text": text, "answers": []}, suggestion) == [suggestion]


@pytest.mark.parametrize("suggestion", [
    "Am construit un site pentru club, care mă va ajuta să intru la facultate.",
    "Am construit un site pentru club, așa că intru sigur la facultate.",
    "Am construit un site pentru club, ceea ce îmi asigură un loc la facultate.",
])
def test_other_forms_of_a_promise_of_admission(rephrasing, suggestion):
    rephrasing.configure(suggesting(suggestion))
    rephrasing.assert_fallback("invalid_output", RO_BODY)

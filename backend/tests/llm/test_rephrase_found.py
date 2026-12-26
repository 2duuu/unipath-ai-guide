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


# --- After the first fixes ---


def _asked(language, text):
    return {**(BODY if language == "en" else RO_BODY), "title": "", "text": text, "answers": []}


@pytest.mark.parametrize("language, suggestion", [
    ("en", "Won the chess contest."), ("en", "Won first place in the chess contest."), ("en", "Took second place in the chess contest."), ("en", "Got a medal in chess."),
    ("en", "Placed first in the chess contest."), ("en", "Came first in the chess contest."), ("en", "Finished second in the chess contest."),
    ("ro", "Am câștigat concursul de șah."), ("ro", "Am obținut locul întâi la șah."), ("ro", "Am obținut locul al doilea la șah."), ("ro", "Am primit un premiu la șah."),
    ("ro", "M-am clasat pe primul loc la șah."), ("ro", "Am ieșit primul la concursul de șah."), ("ro", "Am luat o mențiune la concursul de șah."),
])
def test_an_invented_prize_or_place(rephrasing, language, suggestion):
    rephrasing.configure(suggesting(suggestion))
    rephrasing.assert_fallback("invalid_output", _asked(language, "I go to the chess club" if language == "en" else "merg la clubul de șah"))


@pytest.mark.parametrize("language, text, suggestion", [
    ("en", "i won the chess contest", "Won the school chess contest."), ("en", "i got a medal in chess", "Won a medal in chess."), ("en", "2nd place in chess", "Won second place in chess."),
    ("ro", "am castigat concursul de sah", "Am câștigat concursul de șah."), ("ro", "locul 2 la sah", "Am obținut locul al doilea la șah."), ("ro", "premiu la șah", "Am primit un premiu la șah."),
    ("en", "I come first to the club and open it", "Open the chess club first, before the others arrive."), ("ro", "vin primul la club și îl deschid", "Deschid clubul de șah înaintea celorlalți."),
    ("en", "i play football, we win many matches", "Played football and won many matches with the team."), ("en", "I came first at the chess contest", "Won first place in the chess contest."),
    ("en", "i was 2nd at the chess contest", "Won second place in the chess contest."),
    ("ro", "joc fotbal si castigam multe meciuri", "Am jucat fotbal și am câștigat multe meciuri."), ("ro", "am iesit primul la concursul de sah", "Am câștigat concursul de șah."),
])
def test_a_win_that_the_student_told_of(rephrasing, language, text, suggestion):
    assert rephrasing.suggestions(_asked(language, text), suggestion) == [suggestion]


@pytest.mark.parametrize("name, form", [
    ("Maria", "Mariei"), ("Ioana", "Ioanei"), ("Popescu", "Popescului"), ("Radu", "Radului"), ("Ion", "Ionului"), ("Ștefan", "Ștefanului"),
    ("Andreea", "Andreei"), ("Bianca", "Biancăi"), ("Monica", "Monicăi"),
])
def test_a_name_with_a_romanian_ending_is_replaced(rephrasing, name, form):
    rephrasing.save("contact", {"name": name, "email": "", "phone": ""})
    provider = rephrasing.configure()
    rephrasing.ask({**BODY, "text": f"Proiectul {form} la club"})
    assert "Proiectul [name] la club" in user_text(provider.requests[0])


@pytest.mark.parametrize("name, text", [
    ("Maria", "Marina și marinarii la club"), ("Ion", "Ionela are o misiune la club"), ("Ana", "Analiza bananei la club"), ("Ana", "Am cântat în toți anii la club"),
])
def test_other_words_that_begin_like_a_name_stay(rephrasing, name, text):
    rephrasing.save("contact", {"name": name, "email": "", "phone": ""})
    provider = rephrasing.configure()
    rephrasing.ask({**BODY, "text": text})
    assert text in user_text(provider.requests[0])


@pytest.mark.parametrize("hidden", ["\u200b", "\u200d", "\u2060", "\u00ad", "\ufeff"], ids=["space", "joiner", "word-joiner", "soft-hyphen", "bom"])
def test_invisible_characters_hide_no_number_and_no_name(rephrasing, hidden):
    rephrasing.save("contact", {"name": "Synthetescu", "email": "", "phone": ""})
    provider = rephrasing.configure()
    rephrasing.ask({**BODY, "text": f"Call 0711{hidden}222{hidden}333 or Synthet{hidden}escu now"})
    assert "Call [phone] or [name] now" in user_text(provider.requests[0])


@pytest.mark.parametrize("language, text, suggestion, kept", [
    ("en", "320 people", "Welcomed three hundred and twenty people to the club.", True),
    ("en", "one hundred and fifty posters", "Made 150 posters for the club.", True),
    ("en", "two thousand five hundred flyers", "Handed out 2,500 flyers for the club.", True),
    ("ro", "320 de oameni", "Am primit trei sute douăzeci de oameni la club.", True),
    ("ro", "3 mii de lei", "Am strâns 3.000 de lei pentru club.", True),
    ("ro", "3000 lei", "Am strâns trei mii de lei pentru club.", True),
    ("en", "320 people", "Welcomed three hundred and thirty people to the club.", False),
    ("en", "300 people and 20 helpers", "Welcomed three hundred and twenty people to the club.", False),
    ("ro", "3000 lei", "Am strâns trei sute de lei pentru club.", False),
])
def test_numbers_of_several_words(rephrasing, language, text, suggestion, kept):
    body = _asked(language, text)
    if kept:
        assert rephrasing.suggestions(body, suggestion) == [suggestion]
    else:
        rephrasing.configure(suggesting(suggestion))
        rephrasing.assert_fallback("invalid_output", body)


def test_a_tab_becomes_a_space(rephrasing):
    assert rephrasing.suggestions(BODY, "Built\ta site for the chess club.") == ["Built a site for the chess club."]


@pytest.mark.parametrize("suggestion", ["Built *the site* for the club.", "Built _the site_ for the club.", "# Chess\nBuilt the site for the club."])
def test_other_markdown(rephrasing, suggestion):
    rephrasing.configure(suggesting(suggestion))
    rephrasing.assert_fallback("invalid_output")


@pytest.mark.parametrize("language, text, suggestion", [
    ("en", "site at https://chess.example.com", "Built chess.example.com for the club."), ("en", "in python and node.js", "Built the site with Python/Node.js."),
    ("en", "i helped pupils prepare for the admission exam", "Helped pupils prepare for the admission exam, a chance to teach."),
    ("ro", "produse cu garantie la targ", "Am vândut produse cu garanție la târg."),
    ("ro", "ajut elevi de a V-a, a VI-a si a VII-a", "Am pregătit elevi de a V-a, a VI-a și a VII-a."),
    ("ro", "am ajutat elevii noi in clasa", "Am ajutat elevii noi să fie bine primiți în clasă."),
    ("ro", "am propus idei la consiliu si le-au acceptat", "Am propus idei și am reușit să fie acceptate de consiliu."),
])
def test_other_good_suggestions(rephrasing, language, text, suggestion):
    assert rephrasing.suggestions(_asked(language, text), suggestion) == [suggestion]


@pytest.mark.parametrize("language, question, allowed", [
    ("en", "What was the name of the project?", True), ("ro", "Ce nume are proiectul?", True), ("ro", "Cum se numește proiectul?", True), ("ro", "Cum s-a născut ideea?", True),
    ("en", "How old were the children you taught?", True), ("ro", "Câți elevi din clasa a V-a, a VI-a și a VII-a ai ajutat?", True),
    ("en", "What was the project's name?", True), ("en", "What is the name of the song you played?", True), ("ro", "Care este numele piesei?", True),
    ("en", "What is the name of your best friend?", False), ("ro", "Ce nume ai?", False), ("ro", "Cum te numești?", False),
    ("en", "What are the names of the team members?", False), ("en", "What is the name of the project leader?", False),
])
def test_the_name_of_a_thing_but_not_of_a_person(rephrasing, language, question, allowed):
    rephrasing.configure(asking(question))
    body = _asked(language, "chess")
    if allowed:
        assert rephrasing.ask(body)["question"] == question
    else:
        rephrasing.assert_fallback("invalid_output", body)

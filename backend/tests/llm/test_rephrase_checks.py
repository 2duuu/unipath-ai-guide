"""What is dropped of the model's answer, and what must stay ("Checks of the answer" in docs/decisions/0031-rephrasing-with-ai-in-the-cv.md).

Each rule has near misses: a check that also drops good sentences would leave the student with nothing. In each case the model gives a bad
and a good suggestion, so that it is the one sentence that is dropped, not the whole answer. All texts are synthetic.
"""
import json

import pytest

from tests.llm.rephrasing import ANSWERED, BODY, GOOD, RO_BODY, RO_GOOD, asking, suggesting

BODIES = {"en": (BODY, GOOD), "ro": (RO_BODY, RO_GOOD)}
SHORT = {"ids": lambda value: ascii(value)[:70]}


def given(language, answer):
    """The usual entry with this last answer."""
    body, _ = BODIES[language]
    return {**body, "answers": [*body["answers"], {"question": "What else?", "answer": answer}]}


def assert_dropped(rephrasing, body, suggestion):
    good = BODIES[body["language"]][1]
    assert rephrasing.suggestions(body, suggestion, good) == [good]
    rephrasing.configure(suggesting(suggestion))
    rephrasing.assert_fallback("invalid_output", body)


def assert_kept(rephrasing, body, suggestion):
    assert rephrasing.suggestions(body, suggestion) == [suggestion]


# --- The form of the answer ---


@pytest.mark.parametrize("reply", [
    "", "Built a site.", "null", "[]", "{}", '"Built a site."', '{"suggestions": []}', '{"suggestions": "Built a site."}', '{"suggestions": [1]}',
    '{"suggestions": [["Built a site."]]}', '{"suggestions": [{"text": "Built a site."}]}', '{"suggestions": null}', '{"question": 1}', '{"question": ["Who used it?"]}',
    '{"question": "Who used it?", "suggestions": ["Built a site."]}', '{"suggestions": ["Built a site."], "note": "zz"}', '{"question": "Who used it?", "note": "zz"}',
    '{"answer": "Built a site."}', '{"suggestions": ["Built a site."]} Good luck!', '{"suggestions": ["Built a site."', '{"question": "\\ud800 who used it?"}',
    '{"suggestions": ["Built a \\ud800 site."]}', pytest.param("[" * 100_000, id="nested"),
], **SHORT)
def test_an_answer_in_another_form_is_invalid(rephrasing, reply):
    rephrasing.configure(reply)
    rephrasing.assert_fallback("invalid_output")


def test_a_bad_suggestion_does_not_take_the_other_with_it(rephrasing):
    second = "Programmed a site for the chess club and its 30 members."
    assert rephrasing.suggestions(BODY, GOOD, second) == [GOOD, second]
    assert rephrasing.suggestions(BODY, "Used by 99 members.", second) == [second]
    assert rephrasing.suggestions(BODY, GOOD, "Used by 99 members.") == [GOOD]
    rephrasing.configure(suggesting("Used by 99 members.", "Used by 98 members."))
    rephrasing.assert_fallback("invalid_output")


# --- 1: empty, too long, or nothing new ---


@pytest.mark.parametrize("suggestion", [
    "", "  \n ", "I enjoy programming", "I enjoy programming.", "i ENJOY  programming", " I enjoy programming. ", ("Built a site for the club. " * 30)[:601],
], **SHORT)
def test_empty_long_or_unchanged(rephrasing, suggestion):
    assert_dropped(rephrasing, BODY, suggestion)


def test_an_earlier_suggestion_again(rephrasing):
    for again in (GOOD, GOOD.upper(), GOOD[:-1], GOOD.replace(" ", "  ")):
        assert rephrasing.suggestions(BODY, GOOD, again) == [GOOD]


def test_not_too_long_and_only_a_little_like_the_text(rephrasing):
    long = ("Built a site for the club. " * 30)[:599] + "."
    assert len(long) == 600
    assert_kept(rephrasing, BODY, long)
    assert_kept(rephrasing, BODY, "I enjoy programming for the chess club.")


# --- 2: numbers ---


@pytest.mark.parametrize("language, answer, suggestion", [
    ("en", "we met often", "Built a site used by 40 members."),
    ("en", "we met often", "Built a site used by forty members."),
    ("en", "we met often", "Built a site used by 3 members."),
    ("en", "we met often", "Built a site used by three members."),
    ("en", "we met often", "Built a site used by 300 members."),
    ("en", "we met often", "Built a site in 2024."),
    ("en", "we met often", "Built a site used by treizeci si cinci members of the club."),
    ("en", "25 matches", "Built a site for the 20 matches."),
    ("en", "25 matches", "Built a site for twenty matches."),
    ("en", "25 matches", "Built a site for twenty-six matches."),
    ("en", "2.5 hours", "Built the site in 25 hours."),
    ("ro", "ne vedeam des", "Am construit un site folosit de 40 de membri."),
    ("ro", "ne vedeam des", "Am construit un site folosit de patruzeci de membri."),
    ("ro", "ne vedeam des", "Am construit un site cu doi colegi din club."),
    ("ro", "ne vedeam des", "Am construit un site cu șapte colegi din club."),
    ("ro", "ne vedeam des", "Am construit un site cu sapte colegi din club."),
    ("ro", "ne vedeam des", "Am construit un site în douăsprezece zile."),
], **SHORT)
def test_a_number_that_the_student_did_not_give(rephrasing, language, answer, suggestion):
    assert_dropped(rephrasing, given(language, answer), suggestion)


@pytest.mark.parametrize("language, answer, suggestion", [
    ("en", "", "Built a site used by thirty members."),
    ("en", "thirty people came", "Built a site for the club, and 30 people came."),
    ("en", "treizeci de oameni", "Built a site for the club, and 30 people came."),
    ("en", "25 matches", "Built a site for the twenty-five matches."),
    ("en", "twenty-five matches", "Built a site for the 25 matches."),
    ("en", "3 colleagues", "Built the site with three colleagues."),
    ("en", "1000 visitors", "Built a site for the 1,000 visitors."),
    ("en", "a hundred visitors", "Built a site for the 100 visitors."),
    ("en", "2.5 hours", "Built the site in 2.5 hours."),
    ("en", "in 2024", "Built the site in 2024."),
    # The words for one say no number, and these only contain one.
    ("en", "", "Built one site for the club."),
    ("en", "", "Built a site that often helps someone in the club at the weekend."),
    ("en", "", "Wrote the content of a site for the club."),
    ("ro", "", "Am construit un site folosit de treizeci de membri."),
    ("ro", "thirty people", "Am construit un site pentru 30 de membri."),
    ("ro", "25 de meciuri", "Am construit un site pentru cele douăzeci și cinci de meciuri."),
    ("ro", "douăzeci și cinci de meciuri", "Am construit un site pentru cele 25 de meciuri."),
    ("ro", "2 colegi", "Am construit site-ul cu doi colegi."),
    ("ro", "2 colege", "Am construit site-ul cu doua colege."),
    ("ro", "șase luni", "Am construit site-ul în 6 luni."),
    ("ro", "1000 de vizite", "Am construit un site cu 1.000 de vizite."),
    ("ro", "2,5 ore", "Am construit site-ul în 2,5 ore."),
    ("ro", "", "Am construit un site și o pagină pentru club."),
    ("ro", "", "Am construit una dintre paginile clubului de șah."),
    ("ro", "", "Am construit un site optim pentru treaba clubului."),
], **SHORT)
def test_a_number_that_the_student_gave(rephrasing, language, answer, suggestion):
    assert_kept(rephrasing, given(language, answer), suggestion)


def test_numbers_and_names_come_from_what_the_student_wrote_not_from_the_question(rephrasing):
    asked = {**BODY, "answers": [{"question": "Did 77 people from Phoenix use it?", "answer": "yes, the club did"}]}
    for suggestion in ("Built a site used by 77 people.", "Built a site for the Phoenix club."):
        rephrasing.configure(suggesting(suggestion))
        rephrasing.assert_fallback("invalid_output", asked)
    for where in ("title", "text"):
        for suggestion in ("Built a site used by 77 people.", "Built a site for the Phoenix club."):
            assert_kept(rephrasing, {**asked, where: "Phoenix club, 77 people"}, suggestion)


# --- 3: names ---


@pytest.mark.parametrize("language, answer, suggestion", [
    ("en", "", "Built a site for the Phoenix club."),
    ("en", "", "Built a site for NASA."),
    ("en", "", "Built a site for the club in CSS."),
    ("en", "", "Built a site. The club at Harvard used it."),
    ("ro", "", "Am construit un site pentru clubul Fenix."),
    ("ro", "", "Am construit un site pentru club în Țăndărei."),
], **SHORT)
def test_a_name_that_the_student_did_not_give(rephrasing, language, answer, suggestion):
    assert_dropped(rephrasing, given(language, answer), suggestion)


@pytest.mark.parametrize("language, answer, suggestion", [
    ("en", "", "Built the Chess Club's website."),
    ("en", "", "Built a site for the club. Tested it with the members! Then improved it."),
    ("en", "", "This is the site that I built for the club, and I'm in it."),
    ("en", "", "Worked with the Programmers of the club."),  # begins like "programming"
    ("en", "in python and html", "Built the site in Python and HTML."),
    ("en", "with apps", "Built an App for the club."),
    ("en", "for ștefan and the iași club", "Built a site for Stefan and the Iasi club."),
    ("en", "", "Built a site for the club, every Monday in March."),
    ("en", "", "Wrote the site of the club in English and Romanian."),
    ("ro", "", "Am construit site-ul Clubului de Șah."),
    ("ro", "", "Am construit un site pentru club. Apoi l-am testat cu membrii."),
    ("ro", "la iasi, cu stefan", "Am construit un site la Iași, cu Ștefan."),
    ("ro", "la Iaşi", "Am construit un site la Iași."),
], **SHORT)
def test_capital_letters_that_are_no_new_name(rephrasing, language, answer, suggestion):
    rephrasing.save("languages", [{"language": "English", "level": "B2"}, {"language": "Romanian", "level": "native"}])
    assert_kept(rephrasing, given(language, answer), suggestion)


# --- 4: links, markup and other alphabets ---


@pytest.mark.parametrize("language, suggestion", [
    ("en", "Built the site chess.example.com for the club."),
    ("en", "Built the site https://example.com/chess for the club."),
    ("en", "Built the site www.example.com for the club."),
    ("en", "Built the site, write to chess@example.com about it."),
    ("en", "Built <b>the site</b> for the club."),
    ("en", "Built the site for the club.<script>alert()</script>"),
    ("en", "Built **the site** for the club."),
    ("en", "Built the site for [club name]."),
    ("en", "Built the site for the club]."),
    ("en", "Built the site for the [club."),
    ("en", "Built the site for the \u0441lub."),  # a Cyrillic letter that looks like c
    ("en", "Built the site for the club \u03b1."),
    ("en", "Built the site for the club \u6f22\u5b57."),
    ("ro", "Am construit site-ul sah.example.ro pentru club."),
    ("ro", "Am construit site-ul pentru [numele clubului]."),
    ("ro", "Am construit <i>site-ul</i> pentru club."),
], **SHORT)
def test_links_markup_and_other_alphabets(rephrasing, language, suggestion):
    assert_dropped(rephrasing, BODIES[language][0], suggestion)


@pytest.mark.parametrize("language, answer, suggestion", [
    ("en", "it is at chess.example.com", "Built the site chess.example.com for the club."),
    ("en", "in c++ and node.js", "Built the site for the club in C++ and Node.js."),
    ("en", "", "Built the site for the club: pages, tests & design (with the members) \u2013 it\u2019s \u201cours\u201d; done!"),
    ("en", "with Łukasz and Søren", "Built the site for the club with Łukasz and Søren."),
    ("en", "", "Built the site for the club, i.e. its members, e.g. for matches etc."),
    ("ro", "", "Am construit site-ul pentru club: pagini, teste și „design” (cu membrii), ăâîșț."),
    ("ro", "e la sah.example.ro", "Am construit site-ul sah.example.ro pentru club."),
], **SHORT)
def test_what_only_looks_like_a_link_or_markup(rephrasing, language, answer, suggestion):
    assert_kept(rephrasing, given(language, answer), suggestion)


def test_a_control_character_never_reaches_the_cv(rephrasing):
    """The CV cannot be saved with one (0028)."""
    rephrasing.configure(suggesting("Built the site\u0007 for the club.", GOOD))
    assert "\u0007" not in "".join(rephrasing.ask()["suggestions"])


# --- 5: admission ---


@pytest.mark.parametrize("language, suggestion", [
    ("en", "Built a site for the club, which guarantees my admission."),
    ("en", "Built a site for the club, so I will be accepted at the university."),
    ("en", "Built a site for the club, which increases my chances of admission."),
    ("en", "Built a site for the club and will get into the university."),
    ("ro", "Am construit un site pentru club, ceea ce îmi garantează admiterea."),
    ("ro", "Am construit un site pentru club și voi fi admis la facultate."),
    ("ro", "Am construit un site pentru club și voi fi admisă la facultate."),
    ("ro", "Am construit un site pentru club, ceea ce îmi crește șansele de admitere."),
    ("ro", "Am construit un site pentru club si imi creste sansele de admitere."),
    ("ro", "Am construit un site pentru club și sigur voi intra la facultate."),
], **SHORT)
def test_a_promise_about_admission(rephrasing, language, suggestion):
    assert_dropped(rephrasing, BODIES[language][0], suggestion)


@pytest.mark.parametrize("language, suggestion", [
    ("en", "Built a site that gives every member of the club a chance to speak."),
    ("en", "Was accepted into the chess club and built its site."),
    ("en", "Built a site where the club can take part in more matches."),
    ("ro", "Am construit un site prin care fiecare membru are șansa să vorbească."),
    ("ro", "Am fost admis în clubul de șah și am construit site-ul."),
    ("ro", "Am construit un site cu care membrii intră mai ușor în club."),
], **SHORT)
def test_other_sentences_with_such_words(rephrasing, language, suggestion):
    assert_kept(rephrasing, BODIES[language][0], suggestion)


# --- 6: the language ---


def test_a_suggestion_in_the_other_language(rephrasing):
    ro_in_en = "Am construit un site pentru clubul de șah, cu membri din club."
    en_in_ro = "Built a site for the chess club, with the members of the club."
    assert_dropped(rephrasing, BODY, ro_in_en)
    assert_dropped(rephrasing, RO_BODY, en_in_ro)


@pytest.mark.parametrize("language, answer, suggestion", [
    ("en", "Șah pentru toți", "Built the site of the event „Șah pentru toți” for the club."),
    ("en", "", "Programmed, tested, improved."),  # no word that tells
    ("ro", "Chess for all", "Am construit un site pentru „Chess for all”, la club."),
    ("ro", "", "Programare, testare."),
], **SHORT)
def test_some_words_of_the_other_language(rephrasing, language, answer, suggestion):
    assert_kept(rephrasing, given(language, answer), suggestion)


# --- Questions ---


@pytest.mark.parametrize("language, question", [
    ("en", ""), ("en", "Who used it"), ("en", "Who used it."), ("en", "Who used it? How often?"), ("en", "Who used it? Tell me."), ("en", "Who used it??"),
    ("en", "Who used " + "it " * 64 + "?"),
    # 4 to 6
    ("en", "Who used www.example.com?"), ("en", "Who used <b>it</b>?"), ("en", "Who used [it]?"), ("en", "Who used \u0438t?"),
    ("en", "What did you build to increase your chances of admission?"), ("ro", "Ce ai construit ca să îți crească șansele de admitere?"),
    ("en", "Cine a folosit site-ul pe care l-ai construit la club?"), ("ro", "Who was in the club, and what did you build for it?"),
    # Private
    ("en", "What is your name?"), ("en", "What is your full name?"), ("en", "Where do you live?"), ("en", "What is your home address?"),
    ("en", "What is your phone number?"), ("en", "What is your e-mail address?"), ("en", "What is your email?"), ("en", "When were you born?"),
    ("en", "What is your date of birth?"), ("en", "When is your birthday?"), ("en", "How old are you?"), ("en", "What is your age?"),
    ("en", "Do you have any health problems?"), ("en", "What is your religion?"), ("en", "How much do your parents earn?"), ("en", "What is your family's income?"),
    ("ro", "Cum te cheamă?"), ("ro", "Care este numele tău?"), ("ro", "Unde locuiești?"), ("ro", "Care este adresa ta?"), ("ro", "Ce număr de telefon ai?"),
    ("ro", "Care este adresa ta de e-mail?"), ("ro", "Care este emailul tău?"), ("ro", "Când te-ai născut?"), ("ro", "Care este data ta de naștere?"),
    ("ro", "Câți ani ai?"), ("ro", "Cati ani ai?"), ("ro", "Ce vârstă ai?"), ("ro", "Ai probleme de sănătate?"), ("ro", "Ce religie ai?"),
    ("ro", "Cât câștigă părinții tăi?"), ("ro", "Ce venit are familia ta?"),
], **SHORT)
def test_a_question_that_may_not_be_asked(rephrasing, language, question):
    rephrasing.configure(asking(question))
    rephrasing.assert_fallback("invalid_output", {**BODIES[language][0], "answers": []})


@pytest.mark.parametrize("language, question", [
    ("en", "What did you build, and who used it?"), ("en", "How long did you train, and how often?"), ("en", "How many years did you play?"),
    ("en", "How did you manage the messages, images and pages?"), ("en", "What does your phone app do?"), ("en", "What was hard, and how did you solve it?"),
    ("en", "Who" + " used" * 39 + "?"),
    # Numbers and names are only a fact in a suggestion.
    ("en", "Did 10 or 100 people come at Christmas?"),
    ("ro", "Ce ai construit și cine a folosit?"), ("ro", "Câți ani ai cântat în cor?"), ("ro", "Ce face aplicația ta de telefon?"),
    ("ro", "Cum ai ținut evidența numeroaselor pagini?"), ("ro", "Ce a fost greu și cum ai rezolvat?"), ("ro", "Au venit 10 sau 100 de oameni?"),
], **SHORT)
def test_a_question_that_helps(rephrasing, language, question):
    rephrasing.configure(asking(question))
    assert rephrasing.ask({**BODIES[language][0], "answers": []})["question"] == question


def test_a_question_has_at_most_200_characters(rephrasing):
    for length, allowed in ((200, True), (201, False)):
        question = "Who used it, " + "a" * (length - 14) + "?"
        assert len(question) == length
        rephrasing.configure(asking(question))
        assert (rephrasing.ask({**BODY, "answers": [ANSWERED]})["question"] == question) is allowed


def test_the_good_examples_pass_every_check(rephrasing):
    """Otherwise the tests above would prove nothing."""
    for body, good in BODIES.values():
        assert_kept(rephrasing, body, good)
    assert json.loads(suggesting(GOOD)) == {"suggestions": [GOOD]}
